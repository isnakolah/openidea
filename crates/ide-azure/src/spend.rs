//! Cost in depth for the Cost page: this month and last month by day, resource and service from
//! one Cost Management query per subscription (`2023-03-01`, daily, grouped by resource and
//! service), what moved between the two months, a forecast that knows weekdays, and the budgets
//! (`Microsoft.Consumption/budgets`, `2023-05-01`).
//!
//! Cost Management allows few requests a minute, and four subscriptions are enough to be refused
//! (429). So every read is kept for 30 minutes, the subscriptions are read one after another (also
//! across callers), and a refused read answers with the last reading and says how old it is.

use crate::auth::Resource;
use crate::client::{AzClient, all, arm_url};
use crate::config::{AzureConfig, subscription_and_group};
use crate::cost::usage_date;
use crate::json::{as_number, cell_text, flag, items, last_segment, number, opt_text, text};
use crate::model::{AzCostItem, AzCostPoint, AzResourceKind};
use crate::now_rfc3339;
use crate::resources::{classify, type_of_id};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use jiff::civil::Date;
use parking_lot::Mutex;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use specta::Type;
use std::collections::{BTreeMap, HashMap};
use std::sync::LazyLock;
use std::time::{Duration, Instant};

const COST_API: &str = "2023-03-01";
const BUDGETS_API: &str = "2023-05-01";
/// A cost reading is reused this long.
const KEEP_FOR: Duration = Duration::from_secs(30 * 60);
/// An explicit refresh reads again only a reading older than this.
const REFRESH_AFTER: Duration = Duration::from_secs(5 * 60);
/// The most pages of one query.
const MAX_PAGES: usize = 10;
/// The most resources listed by name; the rest are summed.
const MAX_RESOURCES: usize = 100;
/// The biggest increases and decreases listed.
const MAX_MOVES: usize = 5;
/// The complete days the forecast learns from.
const FORECAST_DAYS: usize = 28;

/// One cell of the query: a day's cost of one resource and service.
#[derive(Clone, Debug, PartialEq)]
pub struct CostRow {
    pub date: String,
    pub resource_id: String,
    pub service: String,
    pub amount: f64,
}

#[derive(Clone)]
struct CostRead {
    at: Instant,
    read_at: String,
    currency: Option<String>,
    rows: Vec<CostRow>,
}

static COSTS: LazyLock<Mutex<HashMap<String, CostRead>>> = LazyLock::new(Default::default);
type BudgetsRead = (Instant, Vec<Value>);
static BUDGET_READS: LazyLock<Mutex<HashMap<String, BudgetsRead>>> = LazyLock::new(Default::default);
/// One cost read at a time, across every caller.
static TURN: LazyLock<tokio::sync::Mutex<()>> = LazyLock::new(Default::default);

/// The resources that are not listed by name.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzCostRest {
    pub count: u32,
    pub amount: f64,
}

/// What cost more or less this month than on the same days of last month.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzCostMove {
    pub name: String,
    /// The resource id, or the service name.
    pub id: String,
    pub kind: AzResourceKind,
    /// `resource` or `service`.
    pub dimension: String,
    /// This month, up to the last complete day.
    pub now: f64,
    /// The same days of last month.
    pub before: f64,
    pub delta: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzBudgetThreshold {
    /// A percentage of the amount.
    pub threshold: f64,
    /// `actual` or `forecasted`.
    pub kind: String,
    pub enabled: bool,
}

/// A budget; who it notifies is never read.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzBudget {
    pub id: String,
    pub name: String,
    pub scope: String,
    pub environment: Option<String>,
    pub amount: f64,
    /// `Monthly`, `Quarterly`, `Annually`…
    pub time_grain: String,
    pub current_spend: f64,
    pub forecast_spend: Option<f64>,
    pub currency: String,
    pub thresholds: Vec<AzBudgetThreshold>,
}

/// The Cost page's reading.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzCostReport {
    pub currency: String,
    pub month_to_date: f64,
    /// This month's total: actual cost of the complete days, then each remaining day at the
    /// average of its weekday over the last four weeks.
    pub forecast: Option<f64>,
    /// The complete days the forecast learnt from.
    pub forecast_days: u32,
    /// This month by day (`YYYY-MM-DD`), oldest first, without gaps.
    pub daily: Vec<AzCostPoint>,
    /// Last month by day.
    pub last_month_daily: Vec<AzCostPoint>,
    pub last_month_total: f64,
    /// Last month up to the same day of the month as this month's last complete day.
    pub last_month_same_days: f64,
    /// The last day with booked cost this month.
    pub through: Option<String>,
    pub by_resource: Vec<AzCostItem>,
    pub resources_rest: AzCostRest,
    pub by_service: Vec<AzCostItem>,
    /// The biggest increases, then the biggest decreases, by resource and by service.
    pub moved: Vec<AzCostMove>,
    pub budgets: Vec<AzBudget>,
    /// When the oldest part of this was read from Cost Management.
    pub fetched_at: String,
    /// Cost Management refused to answer and this is an earlier reading.
    pub stale: bool,
    pub errors: Vec<String>,
}

/// The query for `groups` from `from` to the end of `to`: by day, resource and service.
pub fn report_body(groups: &[String], from: Date, to: Date) -> Value {
    let mut names: Vec<String> = Vec::new();
    for g in groups {
        // Cost data may spell a group's name in lower case.
        for n in [g.clone(), g.to_lowercase()] {
            if !names.contains(&n) {
                names.push(n);
            }
        }
    }
    json!({
        "type": "ActualCost",
        "timeframe": "Custom",
        "timePeriod": {"from": format!("{from}T00:00:00Z"), "to": format!("{to}T23:59:59Z")},
        "dataset": {
            "granularity": "Daily",
            "aggregation": {"totalCost": {"name": "Cost", "function": "Sum"}},
            "grouping": [
                {"type": "Dimension", "name": "ResourceId"},
                {"type": "Dimension", "name": "ServiceName"}
            ],
            "filter": {"dimensions": {"name": "ResourceGroupName", "operator": "In", "values": names}},
        },
    })
}

/// A page of the query's rows and its currency.
pub fn parse_rows(v: &Value) -> (Option<String>, Vec<CostRow>) {
    let columns: Vec<String> = items(v, "/properties/columns").iter().map(|c| text(c, "/name")).collect();
    let at = |name: &str| columns.iter().position(|c| c.eq_ignore_ascii_case(name));
    let cost = ["Cost", "PreTaxCost", "totalCost", "CostUSD"].iter().find_map(|n| at(n));
    let (date, resource, service, currency) = (at("UsageDate"), at("ResourceId"), at("ServiceName"), at("Currency"));
    let cell = |row: &[Value], i: Option<usize>| i.and_then(|i| row.get(i)).map(cell_text).unwrap_or_default();
    let mut found_currency = None;
    let rows = items(v, "/properties/rows")
        .iter()
        .filter_map(Value::as_array)
        .map(|row| {
            if found_currency.is_none() {
                found_currency = Some(cell(row, currency)).filter(|c| !c.is_empty());
            }
            CostRow {
                date: usage_date(&cell(row, date)),
                resource_id: cell(row, resource),
                service: cell(row, service),
                amount: cost.and_then(|i| row.get(i)).and_then(as_number).unwrap_or(0.0),
            }
        })
        .collect();
    (found_currency, rows)
}

/// Each remaining day of the month at the average of its weekday over the last
/// [`FORECAST_DAYS`] complete days (the overall average for a weekday without one), added to the
/// complete days' actual cost. A last day booked at under half the usual is taken as booked late
/// and estimated too. `None` without a complete day to learn from. Returns the total and the days
/// it learnt from.
pub fn weekday_forecast(daily: &BTreeMap<Date, f64>, today: Date) -> Option<(f64, u32)> {
    let mut complete: Vec<(Date, f64)> = daily.iter().filter(|(d, _)| **d < today).map(|(d, a)| (*d, *a)).collect();
    // The last day is often booked a day late: under half of what its weekday usually costs.
    let mut first_estimated = today;
    if let Some(&(last_day, last)) = complete.last() {
        let same: Vec<f64> = complete
            .iter()
            .rev()
            .skip(1)
            .take(FORECAST_DAYS)
            .filter(|(d, _)| d.weekday() == last_day.weekday())
            .map(|(_, a)| *a)
            .collect();
        let usual = if same.is_empty() { 0.0 } else { same.iter().sum::<f64>() / same.len() as f64 };
        if usual > 0.0 && last < usual * 0.5 {
            complete.pop();
            first_estimated = last_day;
        }
    }
    let basis: Vec<(Date, f64)> = complete.iter().rev().take(FORECAST_DAYS).copied().collect();
    if basis.is_empty() {
        return None;
    }
    let overall = basis.iter().map(|(_, a)| a).sum::<f64>() / basis.len() as f64;
    let mut sums = [0.0f64; 7];
    let mut counts = [0u32; 7];
    for (d, a) in &basis {
        let wd = d.weekday().to_monday_zero_offset() as usize;
        sums[wd] += a;
        counts[wd] += 1;
    }
    let estimate = |d: Date| {
        let wd = d.weekday().to_monday_zero_offset() as usize;
        if counts[wd] > 0 { sums[wd] / f64::from(counts[wd]) } else { overall }
    };
    let mut total = 0.0;
    let mut day = today.first_of_month();
    let last = today.last_of_month();
    loop {
        let actual = daily.get(&day).copied().unwrap_or(0.0);
        total += if day < first_estimated { actual } else { actual.max(estimate(day)) };
        if day >= last {
            break;
        }
        day = day.tomorrow().ok()?;
    }
    Some((total, basis.len() as u32))
}

/// The biggest increases (most first) and then the biggest decreases between two sums by key. A
/// move counts when it is at least 1 (in the currency) and, against something, at least 10 %.
pub fn what_moved(now: &HashMap<String, f64>, before: &HashMap<String, f64>, top: usize) -> Vec<(String, f64, f64)> {
    let mut keys: Vec<&String> = now.keys().chain(before.keys()).collect();
    keys.sort();
    keys.dedup();
    let mut moves: Vec<(String, f64, f64)> = keys
        .into_iter()
        .map(|k| (k.clone(), now.get(k).copied().unwrap_or(0.0), before.get(k).copied().unwrap_or(0.0)))
        .filter(|(_, n, b)| {
            let delta = (n - b).abs();
            delta >= 1.0 && (*b <= 0.0 || delta / b >= 0.1)
        })
        .collect();
    moves.sort_by(|a, b| (b.1 - b.2).total_cmp(&(a.1 - a.2)));
    let ups: Vec<_> = moves.iter().filter(|(_, n, b)| n > b).take(top).cloned().collect();
    let downs: Vec<_> = moves.iter().rev().filter(|(_, n, b)| n < b).take(top).cloned().collect();
    ups.into_iter().chain(downs).collect()
}

/// A budget; `None` for one that is not about cost.
pub fn parse_budget(v: &Value, config: &AzureConfig) -> Option<AzBudget> {
    let category = text(v, "/properties/category");
    if !category.is_empty() && !category.eq_ignore_ascii_case("Cost") {
        return None;
    }
    let id = text(v, "/id");
    let lower = id.to_ascii_lowercase();
    let scope = match lower.find("/providers/microsoft.consumption/") {
        Some(at) => id[..at].to_owned(),
        None => String::new(),
    };
    let environment = config.env_of(&scope).map(|e| e.name.clone()).or_else(|| {
        let sub = scope.split('/').filter(|p| !p.is_empty()).nth(1)?;
        let mut envs = config.environments.iter().filter(|e| config.subscription_of(e).eq_ignore_ascii_case(sub));
        match (envs.next(), envs.next()) {
            (Some(only), None) => Some(only.name.clone()),
            _ => None,
        }
    });
    let mut thresholds: Vec<AzBudgetThreshold> = match v.pointer("/properties/notifications") {
        Some(Value::Object(map)) => map
            .values()
            .map(|n| AzBudgetThreshold {
                threshold: number(n, "/threshold").unwrap_or(0.0),
                kind: if text(n, "/thresholdType").eq_ignore_ascii_case("Forecasted") {
                    "forecasted".to_owned()
                } else {
                    "actual".to_owned()
                },
                enabled: flag(n, "/enabled").unwrap_or(true),
            })
            .collect(),
        _ => Vec::new(),
    };
    thresholds.sort_by(|a, b| a.threshold.total_cmp(&b.threshold).then_with(|| a.kind.cmp(&b.kind)));
    Some(AzBudget {
        name: text(v, "/name"),
        environment,
        scope,
        amount: number(v, "/properties/amount").unwrap_or(0.0),
        time_grain: text(v, "/properties/timeGrain"),
        current_spend: number(v, "/properties/currentSpend/amount").unwrap_or(0.0),
        forecast_spend: number(v, "/properties/forecastSpend/amount"),
        currency: opt_text(v, "/properties/currentSpend/unit")
            .or_else(|| opt_text(v, "/properties/forecastSpend/unit"))
            .unwrap_or_default(),
        thresholds,
        id,
    })
}

/// The day of `t` in UTC.
fn utc_day(t: jiff::Timestamp) -> Date {
    t.to_zoned(jiff::tz::TimeZone::UTC).date()
}

/// Reads one subscription's rows through the cache. `Ok((rows, stale))`.
async fn subscription_rows(
    client: &AzClient,
    subscription: &str,
    groups: &[String],
    from: Date,
    to: Date,
    refresh: bool,
    cancel: &CancellationToken,
) -> IdeResult<(CostRead, bool)> {
    let mut sorted: Vec<String> = groups.iter().map(|g| g.to_lowercase()).collect();
    sorted.sort();
    let key = format!(
        "{}|{}|{}|{from}|{to}",
        client.tenant().unwrap_or_default(),
        subscription.to_lowercase(),
        sorted.join(",")
    );
    let cached = COSTS.lock().get(&key).cloned();
    if let Some(c) = &cached {
        let age = c.at.elapsed();
        if age < KEEP_FOR && !(refresh && age > REFRESH_AFTER) {
            return Ok((c.clone(), false));
        }
    }
    let path = format!("/subscriptions/{subscription}/providers/Microsoft.CostManagement/query");
    let body = report_body(groups, from, to);
    let mut url = arm_url(&path, COST_API, &[])?;
    let mut currency = None;
    let mut rows = Vec::new();
    let read = async {
        for _ in 0..MAX_PAGES {
            let page = client.query(Resource::Arm, url.clone(), &body, cancel).await?;
            let (c, found) = parse_rows(&page);
            if currency.is_none() {
                currency = c;
            }
            rows.extend(found);
            match opt_text(&page, "/properties/nextLink").and_then(|l| Url::parse(&l).ok()) {
                Some(next) if next.host_str() == url.host_str() && next.scheme() == "https" => url = next,
                _ => break,
            }
        }
        IdeResult::Ok(())
    }
    .await;
    match read {
        Ok(()) => {
            let fresh = CostRead { at: Instant::now(), read_at: now_rfc3339(), currency, rows };
            COSTS.lock().insert(key, fresh.clone());
            Ok((fresh, false))
        }
        // Refused: the last reading, however old, says more than nothing.
        Err(e) if e.kind == ErrorKind::Unavailable => match cached {
            Some(c) => Ok((c, true)),
            None => Err(e),
        },
        Err(e) => Err(e),
    }
}

/// The budgets at `scope` through a 30-minute cache.
async fn budgets_at(
    client: &AzClient,
    scope: &str,
    refresh: bool,
    cancel: &CancellationToken,
) -> IdeResult<Vec<Value>> {
    let key = format!("{}|{}", client.tenant().unwrap_or_default(), scope.to_lowercase());
    let cached = BUDGET_READS.lock().get(&key).cloned();
    if let Some((at, found)) = &cached {
        let age = at.elapsed();
        if age < KEEP_FOR && !(refresh && age > REFRESH_AFTER) {
            return Ok(found.clone());
        }
    }
    let path = format!("{scope}/providers/Microsoft.Consumption/budgets");
    match client.arm_list(&path, BUDGETS_API, &[], cancel).await {
        Ok(found) => {
            BUDGET_READS.lock().insert(key, (Instant::now(), found.clone()));
            Ok(found)
        }
        Err(e) if e.kind == ErrorKind::Unavailable && cached.is_some() => {
            Ok(cached.map(|(_, f)| f).unwrap_or_default())
        }
        Err(e) => Err(e),
    }
}

/// `{name, id, kind}` of a resource id.
fn resource_item(id: &str, amount: f64) -> AzCostItem {
    AzCostItem { name: last_segment(id), kind: classify(&type_of_id(id)), id: id.to_owned(), amount }
}

/// The Cost page's reading for `env`'s resource groups (`None`: every environment's).
pub async fn report(
    client: &AzClient,
    config: &AzureConfig,
    env: Option<&str>,
    refresh: bool,
    cancel: &CancellationToken,
) -> IdeResult<AzCostReport> {
    let wanted: Vec<&crate::config::AzureEnvironment> = match env {
        Some(name) => vec![config.env(name)?],
        None => config.environments.iter().collect(),
    };
    // Each subscription is read for all of its environments' groups, so another filter reuses it.
    let mut by_subscription: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for e in &config.environments {
        by_subscription
            .entry(config.subscription_of(e).to_lowercase())
            .or_default()
            .extend(e.resource_groups.iter().cloned());
    }
    let wanted_groups: Vec<(String, String)> = wanted
        .iter()
        .flat_map(|e| {
            let sub = config.subscription_of(e).to_lowercase();
            e.resource_groups.iter().map(move |g| (sub.clone(), g.to_lowercase()))
        })
        .collect();
    let today = utc_day(jiff::Timestamp::now());
    let month_start = today.first_of_month();
    let last_month_start = month_start.yesterday().map_err(|e| IdeError::internal(e.to_string()))?.first_of_month();

    let _turn = tokio::select! {
        t = TURN.lock() => t,
        () = cancel.cancelled() => return Err(IdeError::cancelled()),
    };
    let mut rows: Vec<CostRow> = Vec::new();
    let mut currency = None;
    let mut stale = false;
    let mut oldest: Option<String> = None;
    let mut errors = Vec::new();
    let mut first_error = None;
    let mut any_ok = false;
    // Each subscription has its own Cost Management limit: read them side by side.
    let chosen: Vec<(&String, &Vec<String>)> =
        by_subscription.iter().filter(|(sub, _)| wanted_groups.iter().any(|(s, _)| s == *sub)).collect();
    let reads = futures::future::join_all(
        chosen
            .iter()
            .map(|(sub, groups)| subscription_rows(client, sub, groups, last_month_start, today, refresh, cancel)),
    )
    .await;
    for ((subscription, _), read) in chosen.iter().zip(reads) {
        match read {
            Ok((read, was_stale)) => {
                any_ok = true;
                stale |= was_stale;
                currency = currency.or(read.currency.clone());
                if oldest.as_ref().is_none_or(|o| read.read_at < *o) {
                    oldest = Some(read.read_at.clone());
                }
                rows.extend(read.rows.into_iter().filter(|r| {
                    subscription_and_group(&r.resource_id).is_some_and(|(s, g)| {
                        wanted_groups.iter().any(|(ws, wg)| ws.eq_ignore_ascii_case(s) && wg.eq_ignore_ascii_case(g))
                    })
                }));
            }
            Err(e) if e.kind == ErrorKind::Cancelled => return Err(e),
            Err(e) => {
                errors.push(format!("Cost of {subscription}: {}", e.message));
                first_error.get_or_insert(e);
            }
        }
    }
    if let (false, Some(e)) = (any_ok, first_error) {
        return Err(e);
    }

    // Budgets: of each subscription and of each wanted group.
    let mut budget_scopes: Vec<String> = by_subscription
        .keys()
        .filter(|s| wanted_groups.iter().any(|(ws, _)| ws == *s))
        .map(|s| format!("/subscriptions/{s}"))
        .collect();
    budget_scopes.extend(wanted_groups.iter().map(|(s, g)| format!("/subscriptions/{s}/resourceGroups/{g}")));
    let mut budgets = Vec::new();
    let found = all(budget_scopes.iter().map(|scope| budgets_at(client, scope, refresh, cancel)).collect()).await;
    for (scope, read) in budget_scopes.iter().zip(found) {
        match read {
            Ok(found) => budgets.extend(found.iter().filter_map(|v| parse_budget(v, config))),
            Err(e) if e.kind == ErrorKind::Cancelled => return Err(e),
            Err(e) => errors.push(format!("Budgets of {}: {}", last_segment(scope), e.message)),
        }
    }
    budgets.retain(|b| {
        env.is_none() || b.environment.as_deref().is_some_and(|e| env.is_some_and(|w| w.eq_ignore_ascii_case(e)))
    });
    budgets.dedup_by(|a, b| a.id.eq_ignore_ascii_case(&b.id));

    Ok(summarize(rows, currency, today, budgets, oldest.unwrap_or_else(now_rfc3339), stale, errors))
}

/// The report of `rows` (this month and last month) as of `today`.
#[allow(clippy::too_many_arguments)]
pub fn summarize(
    rows: Vec<CostRow>,
    currency: Option<String>,
    today: Date,
    budgets: Vec<AzBudget>,
    fetched_at: String,
    stale: bool,
    errors: Vec<String>,
) -> AzCostReport {
    let month_start = today.first_of_month();
    let parse = |d: &str| d.get(..10).and_then(|d| d.parse::<Date>().ok());
    let mut by_day: BTreeMap<Date, f64> = BTreeMap::new();
    let mut resources_now: HashMap<String, f64> = HashMap::new();
    let mut services_now: HashMap<String, f64> = HashMap::new();
    let mut parsed: Vec<(Date, &CostRow)> = Vec::new();
    for r in &rows {
        let Some(d) = parse(&r.date) else { continue };
        *by_day.entry(d).or_default() += r.amount;
        parsed.push((d, r));
        if d >= month_start {
            *resources_now.entry(r.resource_id.to_lowercase()).or_default() += r.amount;
            *services_now.entry(r.service.clone()).or_default() += r.amount;
        }
    }
    let through = by_day.keys().filter(|d| **d >= month_start).max().copied();
    // This month's days without gaps, up to the last one with cost.
    let mut daily = Vec::new();
    if let Some(end) = through {
        let mut d = month_start;
        while d <= end {
            daily.push(AzCostPoint { date: d.to_string(), amount: by_day.get(&d).copied().unwrap_or(0.0) });
            match d.tomorrow() {
                Ok(next) => d = next,
                Err(_) => break,
            }
        }
    }
    let last_month: Vec<AzCostPoint> = by_day
        .iter()
        .filter(|(d, _)| **d < month_start)
        .map(|(d, a)| AzCostPoint { date: d.to_string(), amount: *a })
        .collect();
    // The same days: up to the last complete day of this month.
    let last_complete = by_day.keys().filter(|d| **d >= month_start && **d < today).max().map(|d| d.day());
    let same_day = |d: Date| last_complete.is_some_and(|n| d.day() <= n);
    let mut resources_before: HashMap<String, f64> = HashMap::new();
    let mut services_before: HashMap<String, f64> = HashMap::new();
    let mut resources_same: HashMap<String, f64> = HashMap::new();
    let mut services_same: HashMap<String, f64> = HashMap::new();
    for (d, r) in &parsed {
        if *d < month_start && same_day(*d) {
            *resources_before.entry(r.resource_id.to_lowercase()).or_default() += r.amount;
            *services_before.entry(r.service.clone()).or_default() += r.amount;
        }
        if *d >= month_start && *d < today {
            *resources_same.entry(r.resource_id.to_lowercase()).or_default() += r.amount;
            *services_same.entry(r.service.clone()).or_default() += r.amount;
        }
    }
    let mut moved: Vec<AzCostMove> = what_moved(&resources_same, &resources_before, MAX_MOVES)
        .into_iter()
        .map(|(id, now, before)| {
            let item = resource_item(&id, now);
            AzCostMove {
                name: item.name,
                id,
                kind: item.kind,
                dimension: "resource".to_owned(),
                now,
                before,
                delta: now - before,
            }
        })
        .collect();
    moved.extend(what_moved(&services_same, &services_before, MAX_MOVES).into_iter().map(|(name, now, before)| {
        AzCostMove {
            id: name.clone(),
            name,
            kind: AzResourceKind::Other,
            dimension: "service".to_owned(),
            now,
            before,
            delta: now - before,
        }
    }));
    let mut by_resource: Vec<AzCostItem> =
        resources_now.iter().filter(|(id, _)| !id.is_empty()).map(|(id, amount)| resource_item(id, *amount)).collect();
    by_resource.sort_by(|a, b| b.amount.total_cmp(&a.amount));
    let rest: Vec<AzCostItem> =
        if by_resource.len() > MAX_RESOURCES { by_resource.split_off(MAX_RESOURCES) } else { Vec::new() };
    let mut by_service: Vec<AzCostItem> = services_now
        .into_iter()
        .map(|(name, amount)| AzCostItem { id: name.clone(), name, kind: AzResourceKind::Other, amount })
        .collect();
    by_service.sort_by(|a, b| b.amount.total_cmp(&a.amount));
    let forecast = weekday_forecast(&by_day, today);
    AzCostReport {
        currency: currency.unwrap_or_default(),
        month_to_date: daily.iter().map(|p| p.amount).sum(),
        forecast: forecast.map(|(f, _)| f),
        forecast_days: forecast.map_or(0, |(_, n)| n),
        daily,
        last_month_total: last_month.iter().map(|p| p.amount).sum(),
        last_month_same_days: resources_before.values().sum(),
        last_month_daily: last_month,
        through: through.map(|d| d.to_string()),
        resources_rest: AzCostRest { count: rest.len() as u32, amount: rest.iter().map(|r| r.amount).sum() },
        by_resource,
        by_service,
        moved,
        budgets,
        fetched_at,
        stale,
        errors,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use jiff::civil::date;

    const SUB: &str = "00000000-0000-0000-0000-000000000001";

    fn config() -> AzureConfig {
        crate::config::parse(&format!(
            "version = 1\nsubscription = \"{SUB}\"\n[[environment]]\nname = \"dev\"\nresource_groups = [\"rg-dev\"]\n"
        ))
        .unwrap()
    }

    #[test]
    fn asks_for_two_months_by_day_resource_and_service() {
        let body = report_body(&["RG-Dev".to_owned()], date(2026, 11, 1), date(2026, 12, 27));
        assert_eq!(body["timeframe"], "Custom");
        assert_eq!(body["timePeriod"]["from"], "2026-11-01T00:00:00Z");
        assert_eq!(body["timePeriod"]["to"], "2026-12-27T23:59:59Z");
        assert_eq!(body["dataset"]["granularity"], "Daily");
        assert_eq!(body["dataset"]["grouping"][0]["name"], "ResourceId");
        assert_eq!(body["dataset"]["grouping"][1]["name"], "ServiceName");
        assert_eq!(body["dataset"]["filter"]["dimensions"]["values"], json!(["RG-Dev", "rg-dev"]));
    }

    #[test]
    fn reads_rows_by_column_name() {
        let v = json!({"properties": {
            "columns": [{"name": "Cost"}, {"name": "UsageDate"}, {"name": "ResourceId"}, {"name": "ServiceName"}, {"name": "Currency"}],
            "rows": [[1.5, 20261201, "/subscriptions/s/resourcegroups/rg-dev/providers/microsoft.app/containerapps/ca-api", "Azure Container Apps", "EUR"]]
        }});
        let (currency, rows) = parse_rows(&v);
        assert_eq!(currency.as_deref(), Some("EUR"));
        assert_eq!(rows[0].date, "2026-12-01");
        assert_eq!(rows[0].service, "Azure Container Apps");
        assert!((rows[0].amount - 1.5).abs() < 1e-9);
    }

    fn days(from: Date, amounts: &[f64]) -> BTreeMap<Date, f64> {
        let mut out = BTreeMap::new();
        let mut d = from;
        for a in amounts {
            out.insert(d, *a);
            d = d.tomorrow().unwrap();
        }
        out
    }

    #[test]
    fn forecasts_by_weekday() {
        // From Monday 2026-11-30: weekdays cost 10, weekends 2.
        let mut amounts = Vec::new();
        for i in 0..27 {
            amounts.push(if i % 7 >= 5 { 2.0 } else { 10.0 });
        }
        let daily = days(date(2026, 11, 30), &amounts);
        // Today is Sunday 2026-12-27 (index 27 would be a Monday; the 26 complete days of December).
        let (total, basis) = weekday_forecast(&daily, date(2026, 12, 27)).unwrap();
        assert_eq!(basis, 27);
        // December: 1..26 actual, then the 27th (Sunday, 2) to the 31st (Thursday, 10) estimated.
        let actual: f64 = daily.iter().filter(|(d, _)| **d >= date(2026, 12, 1)).map(|(_, a)| a).sum();
        let expected = actual + 2.0 + 10.0 * 4.0;
        assert!((total - expected).abs() < 1e-9, "{total} vs {expected}");
        // A straight line would say otherwise.
        assert!(weekday_forecast(&BTreeMap::new(), date(2026, 12, 27)).is_none());
    }

    #[test]
    fn treats_a_low_last_day_as_booked_late() {
        let mut amounts = vec![10.0; 9];
        amounts.push(1.0);
        let daily = days(date(2026, 12, 1), &amounts);
        let (total, basis) = weekday_forecast(&daily, date(2026, 12, 11)).unwrap();
        assert_eq!(basis, 9);
        // 9 days of 10, then the 10th and the 21 days after at 10.
        assert!((total - 310.0).abs() < 1e-9, "{total}");
    }

    #[test]
    fn lists_what_moved_most() {
        let now = HashMap::from([
            ("a".to_owned(), 50.0),
            ("b".to_owned(), 10.5),
            ("c".to_owned(), 2.0),
            ("d".to_owned(), 100.0),
        ]);
        let before = HashMap::from([
            ("a".to_owned(), 20.0),
            ("b".to_owned(), 10.0),
            ("c".to_owned(), 9.0),
            ("e".to_owned(), 4.0),
            ("d".to_owned(), 99.5),
        ]);
        let moved = what_moved(&now, &before, 5);
        let keys: Vec<&str> = moved.iter().map(|(k, _, _)| k.as_str()).collect();
        // a +30 up; c −7 and e −4 down, the biggest first; b and d moved too little.
        assert_eq!(keys, ["a", "c", "e"]);
    }

    #[test]
    fn reads_budgets_without_who_hears() {
        let v = json!({
            "id": format!("/subscriptions/{SUB}/resourceGroups/rg-dev/providers/Microsoft.Consumption/budgets/budget-dev"),
            "name": "budget-dev",
            "properties": {
                "category": "Cost", "amount": 900, "timeGrain": "Monthly",
                "currentSpend": {"amount": 612.5, "unit": "USD"}, "forecastSpend": {"amount": 880, "unit": "USD"},
                "notifications": {
                    "a": {"enabled": true, "operator": "GreaterThan", "threshold": 100, "thresholdType": "Actual", "contactEmails": ["x@example.org"]},
                    "f": {"enabled": true, "operator": "GreaterThan", "threshold": 90, "thresholdType": "Forecasted"}
                }
            }
        });
        let b = parse_budget(&v, &config()).unwrap();
        assert_eq!((b.environment.as_deref(), b.amount, b.current_spend), (Some("dev"), 900.0, 612.5));
        assert_eq!(b.forecast_spend, Some(880.0));
        assert_eq!(
            b.thresholds.iter().map(|t| (t.threshold, t.kind.as_str())).collect::<Vec<_>>(),
            [(90.0, "forecasted"), (100.0, "actual")]
        );
        assert!(!serde_json::to_string(&b).unwrap().contains("example.org"));
        let usage = json!({"id": "x", "properties": {"category": "Usage"}});
        assert!(parse_budget(&usage, &config()).is_none());
    }

    #[test]
    fn summarizes_two_months() {
        let api = format!("/subscriptions/{SUB}/resourcegroups/rg-dev/providers/microsoft.app/containerapps/ca-api");
        let row = |d: &str, amount: f64| CostRow {
            date: d.into(),
            resource_id: api.clone(),
            service: "Container Apps".into(),
            amount,
        };
        let rows = vec![
            row("2026-11-01", 5.0),
            row("2026-11-02", 5.0),
            row("2026-11-20", 5.0),
            row("2026-12-01", 9.0),
            row("2026-12-03", 9.0),
        ];
        let r = summarize(rows, Some("USD".into()), date(2026, 12, 4), vec![], "t".into(), false, vec![]);
        assert_eq!(r.daily.len(), 3);
        assert_eq!(r.daily[1].amount, 0.0);
        assert_eq!(r.through.as_deref(), Some("2026-12-03"));
        assert!((r.month_to_date - 18.0).abs() < 1e-9);
        assert!((r.last_month_total - 15.0).abs() < 1e-9);
        // Same days: November 1–3.
        assert!((r.last_month_same_days - 10.0).abs() < 1e-9);
        assert_eq!(r.by_resource[0].name, "ca-api");
        assert_eq!(r.by_resource[0].kind, AzResourceKind::ContainerApp);
        assert!(r.moved.iter().any(|m| m.dimension == "resource" && (m.delta - 8.0).abs() < 1e-9));
        assert!(r.forecast.is_some());
    }
}
