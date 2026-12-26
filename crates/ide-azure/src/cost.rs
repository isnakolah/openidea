//! Cost of the month so far from Cost Management (`2023-03-01`), for the resource groups of one
//! environment or of all of them: by day, by resource and by service. The queries run one after
//! another: Cost Management allows few requests a minute.

use crate::auth::Resource;
use crate::client::{AzClient, arm_url};
use crate::config::AzureConfig;
use crate::json::{as_number, cell_text, items, text};
use crate::model::{AzCost, AzCostItem, AzCostPoint, AzResourceKind};
use crate::resources::{classify, type_of_id};
use ide_core::{CancellationToken, IdeResult};
use jiff::civil::Date;
use serde_json::{Value, json};
use std::collections::BTreeMap;

const API: &str = "2023-03-01";
/// The most resources listed.
const MAX_RESOURCES: usize = 25;

/// What a query groups by.
#[derive(Clone, Copy)]
enum Grouping {
    Day,
    Resource,
    Service,
}

fn query_body(groups: &[String], grouping: Grouping) -> Value {
    // Cost data may spell a group's name in lower case.
    let mut names: Vec<String> = Vec::new();
    for g in groups {
        for n in [g.clone(), g.to_lowercase()] {
            if !names.contains(&n) {
                names.push(n);
            }
        }
    }
    let mut dataset = json!({
        "granularity": if matches!(grouping, Grouping::Day) { "Daily" } else { "None" },
        "aggregation": {"totalCost": {"name": "Cost", "function": "Sum"}},
        "filter": {"dimensions": {"name": "ResourceGroupName", "operator": "In", "values": names}},
    });
    let dimension = match grouping {
        Grouping::Day => None,
        Grouping::Resource => Some("ResourceId"),
        Grouping::Service => Some("ServiceName"),
    };
    if let Some(d) = dimension {
        dataset["grouping"] = json!([{"type": "Dimension", "name": d}]);
    }
    json!({"type": "ActualCost", "timeframe": "MonthToDate", "dataset": dataset})
}

/// A query answer's rows as (cost, other columns by name).
struct CostRows {
    columns: Vec<String>,
    rows: Vec<Vec<Value>>,
}

impl CostRows {
    fn parse(v: &Value) -> Self {
        Self {
            columns: items(v, "/properties/columns").iter().map(|c| text(c, "/name")).collect(),
            rows: items(v, "/properties/rows").iter().filter_map(|r| r.as_array().cloned()).collect(),
        }
    }

    fn index(&self, name: &str) -> Option<usize> {
        self.columns.iter().position(|c| c.eq_ignore_ascii_case(name))
    }

    /// The aggregated column: `Cost`, else what Cost Management named it.
    fn cost_index(&self) -> Option<usize> {
        ["Cost", "PreTaxCost", "totalCost", "CostUSD"].iter().find_map(|n| self.index(n))
    }

    fn cells(&self, column: &str) -> impl Iterator<Item = (f64, String)> + '_ {
        let (cost, other) = (self.cost_index(), self.index(column));
        self.rows.iter().map(move |r| {
            let amount = cost.and_then(|i| r.get(i)).and_then(as_number).unwrap_or(0.0);
            let value = other.and_then(|i| r.get(i)).map(cell_text).unwrap_or_default();
            (amount, value)
        })
    }

    fn currency(&self) -> Option<String> {
        self.cells("Currency").map(|(_, c)| c).find(|c| !c.is_empty())
    }
}

/// `20261205` as `2026-12-05`.
pub fn usage_date(raw: &str) -> String {
    let digits = raw.trim().split('.').next().unwrap_or_default();
    if digits.len() == 8 && digits.bytes().all(|b| b.is_ascii_digit()) {
        format!("{}-{}-{}", &digits[..4], &digits[4..6], &digits[6..])
    } else {
        raw.to_owned()
    }
}

/// The month's total projected from the daily average of the days before `today`; `None` on the
/// first day of the month.
pub fn project(daily: &[AzCostPoint], today: Date) -> Option<f64> {
    let complete_days = i32::from(today.day()) - 1;
    if complete_days <= 0 {
        return None;
    }
    let today_text = today.to_string();
    let complete: f64 = daily.iter().filter(|p| p.date < today_text).map(|p| p.amount).sum();
    let remaining = i32::from(today.days_in_month()) - complete_days;
    Some(complete + complete / f64::from(complete_days) * f64::from(remaining))
}

/// Cost of `env`'s resource groups (`None`: every environment's).
pub async fn cost(
    client: &AzClient,
    config: &AzureConfig,
    env: Option<&str>,
    cancel: &CancellationToken,
) -> IdeResult<AzCost> {
    let envs = match env {
        Some(name) => vec![config.env(name)?],
        None => config.environments.iter().collect(),
    };
    let mut by_subscription: BTreeMap<String, Vec<String>> = BTreeMap::new();
    for e in envs {
        by_subscription
            .entry(config.subscription_of(e).to_lowercase())
            .or_default()
            .extend(e.resource_groups.iter().cloned());
    }
    let mut currency = None;
    let mut daily: BTreeMap<String, f64> = BTreeMap::new();
    let mut by_resource: Vec<AzCostItem> = Vec::new();
    let mut by_service: BTreeMap<String, f64> = BTreeMap::new();
    for (subscription, groups) in &by_subscription {
        let path = format!("/subscriptions/{subscription}/providers/Microsoft.CostManagement/query");
        for grouping in [Grouping::Day, Grouping::Resource, Grouping::Service] {
            let url = arm_url(&path, API, &[])?;
            let rows = CostRows::parse(&client.query(Resource::Arm, url, &query_body(groups, grouping), cancel).await?);
            if currency.is_none() {
                currency = rows.currency();
            }
            match grouping {
                Grouping::Day => {
                    for (amount, date) in rows.cells("UsageDate") {
                        *daily.entry(usage_date(&date)).or_default() += amount;
                    }
                }
                Grouping::Resource => by_resource.extend(rows.cells("ResourceId").map(|(amount, id)| AzCostItem {
                    name: crate::json::last_segment(&id),
                    kind: classify(&type_of_id(&id)),
                    id,
                    amount,
                })),
                Grouping::Service => {
                    for (amount, service) in rows.cells("ServiceName") {
                        *by_service.entry(service).or_default() += amount;
                    }
                }
            }
        }
    }
    let daily: Vec<AzCostPoint> = daily.into_iter().map(|(date, amount)| AzCostPoint { date, amount }).collect();
    by_resource.sort_by(|a, b| b.amount.total_cmp(&a.amount));
    by_resource.truncate(MAX_RESOURCES);
    let mut services: Vec<AzCostItem> = by_service
        .into_iter()
        .map(|(name, amount)| AzCostItem { id: name.clone(), name, kind: AzResourceKind::Other, amount })
        .collect();
    services.sort_by(|a, b| b.amount.total_cmp(&a.amount));
    let today = jiff::Timestamp::now().to_zoned(jiff::tz::TimeZone::UTC).date();
    Ok(AzCost {
        currency: currency.unwrap_or_default(),
        month_to_date: daily.iter().map(|p| p.amount).sum(),
        forecast: project(&daily, today),
        daily,
        by_resource,
        by_service: services,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_for_the_month_to_date_of_the_groups() {
        let body = query_body(&["RG-Shop-Dev".to_owned()], Grouping::Resource);
        assert_eq!(body["timeframe"], "MonthToDate");
        assert_eq!(body["dataset"]["granularity"], "None");
        assert_eq!(body["dataset"]["grouping"][0]["name"], "ResourceId");
        assert_eq!(body["dataset"]["filter"]["dimensions"]["values"], json!(["RG-Shop-Dev", "rg-shop-dev"]));
        let daily = query_body(&["rg".to_owned()], Grouping::Day);
        assert_eq!(daily["dataset"]["granularity"], "Daily");
        assert!(daily["dataset"].get("grouping").is_none());
    }

    #[test]
    fn reads_rows_by_column_name() {
        let v = json!({"properties": {
            "columns": [{"name": "Cost", "type": "Number"}, {"name": "UsageDate", "type": "Number"}, {"name": "Currency", "type": "String"}],
            "rows": [[1.25, 20261201, "EUR"], [2.5, 20261202, "EUR"]]
        }});
        let rows = CostRows::parse(&v);
        let cells: Vec<(f64, String)> = rows.cells("UsageDate").collect();
        assert_eq!(cells, [(1.25, "20261201".to_owned()), (2.5, "20261202".to_owned())]);
        assert_eq!(rows.currency().as_deref(), Some("EUR"));
        assert_eq!(usage_date("20261201"), "2026-12-01");
        assert_eq!(usage_date("2026-12-01T00:00:00"), "2026-12-01T00:00:00");
    }

    #[test]
    fn projects_the_month_from_complete_days() {
        let daily: Vec<AzCostPoint> = (1..=10)
            .map(|d| AzCostPoint { date: format!("2026-12-{d:02}"), amount: if d == 10 { 1.0 } else { 3.0 } })
            .collect();
        // Nine complete days at 3 a day, 31 days: 93; today's partial cost is left out.
        let f = project(&daily, jiff::civil::date(2026, 12, 10)).unwrap();
        assert!((f - 93.0).abs() < 1e-9, "{f}");
        assert_eq!(project(&daily, jiff::civil::date(2026, 12, 1)), None);
    }
}
