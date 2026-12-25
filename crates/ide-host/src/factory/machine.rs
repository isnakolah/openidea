//! What all factories open in this host take of the machine together: the Builders and Testers at
//! work, and the processor and memory last measured. Each factory holds the sum against its own
//! limits, so none goes past the number its page shows.

use ide_core::CancellationToken;
use ide_factory::limits::{self, Elsewhere};
use ide_factory::{Role, Usage, UsagePlace};
use parking_lot::Mutex;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Notify;
use tokio::sync::futures::Notified;

/// A factory that could not take the news in hears it again after this long.
const TELL_AGAIN: Duration = Duration::from_secs(5);

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    Builder,
    Tester,
}

impl Kind {
    /// `None` for roles without a limit of their own.
    pub fn of(role: Role) -> Option<Self> {
        match role {
            Role::Builder => Some(Self::Builder),
            Role::Tester => Some(Self::Tester),
            _ => None,
        }
    }

    pub fn role(self) -> Role {
        match self {
            Self::Builder => Role::Builder,
            Self::Tester => Role::Tester,
        }
    }
}

/// What one factory takes.
#[derive(Debug, Default)]
struct Used {
    /// How many [`Seat`]s there are for each; however many, it is one place.
    seats: BTreeMap<(Kind, u32), u32>,
    cpu_cores: f64,
    memory_gb: f64,
}

impl Used {
    fn count(&self, kind: Kind) -> u32 {
        self.seats.keys().filter(|(k, _)| *k == kind).count() as u32
    }

    fn is_nothing(&self) -> bool {
        self.seats.is_empty() && self.cpu_cores == 0.0 && self.memory_gb == 0.0
    }
}

/// By the main checkout of each factory's project. In order, so that the same use always adds up to
/// the same number.
#[derive(Debug, Default)]
pub struct Machine {
    factories: Mutex<BTreeMap<PathBuf, Used>>,
    moved: Notify,
}

/// A place of the machine, given back when this is dropped.
#[derive(Debug)]
pub struct Seat {
    machine: Arc<Machine>,
    home: PathBuf,
    key: (Kind, u32),
}

impl Drop for Seat {
    fn drop(&mut self) {
        let mut all = self.machine.factories.lock();
        let Some(used) = all.get_mut(&self.home) else { return };
        let Some(handles) = used.seats.get_mut(&self.key) else { return };
        *handles -= 1;
        if *handles > 0 {
            return;
        }
        used.seats.remove(&self.key);
        if used.is_nothing() {
            all.remove(&self.home);
        }
        drop(all);
        self.machine.moved.notify_waiters();
    }
}

impl Machine {
    /// Takes a place for the work on `task`, unless `most` of its kind are at work in all factories.
    /// A task that has one keeps it whatever the limit says.
    pub fn enter(self: &Arc<Self>, home: &Path, task: u32, kind: Kind, most: u32) -> Option<Seat> {
        let key = (kind, task);
        let new = {
            let mut all = self.factories.lock();
            let new = !all.get(home).is_some_and(|used| used.seats.contains_key(&key));
            if new && all.values().map(|used| used.count(kind)).sum::<u32>() >= most {
                return None;
            }
            *all.entry(home.to_path_buf()).or_default().seats.entry(key).or_default() += 1;
            new
        };
        if new {
            self.moved.notify_waiters();
        }
        Some(Seat { machine: self.clone(), home: home.to_path_buf(), key })
    }

    /// How many are at work in all factories.
    pub fn at_work(&self, kind: Kind) -> u32 {
        self.factories.lock().values().map(|used| used.count(kind)).sum()
    }

    /// Takes in what a factory measured. The IDE's own part is left out: every factory measures it.
    pub fn used(&self, home: &Path, now: &Usage) {
        let ide = now.parts.iter().filter(|p| p.place == UsagePlace::Ide);
        let (cores, gb) = ide.fold((0.0, 0.0), |(cores, gb), p| (cores + p.cpu_cores, gb + p.memory_gb));
        let own = |all: f64, ide: f64| limits::round((all - ide).max(0.0));
        self.measured(home, own(now.cpu_cores.used, cores), own(now.memory_gb.used, gb));
    }

    /// The factory is closed or belongs to another process now: nothing it measured counts any more.
    pub fn leave(&self, home: &Path) {
        self.measured(home, 0.0, 0.0);
    }

    fn measured(&self, home: &Path, cpu_cores: f64, memory_gb: f64) {
        {
            let mut all = self.factories.lock();
            let before = all.get(home).map_or((0.0, 0.0), |used| (used.cpu_cores, used.memory_gb));
            if before == (cpu_cores, memory_gb) {
                return;
            }
            let used = all.entry(home.to_path_buf()).or_default();
            (used.cpu_cores, used.memory_gb) = (cpu_cores, memory_gb);
            if used.is_nothing() {
                all.remove(home);
            }
        }
        self.moved.notify_waiters();
    }

    /// What the factories beside the one of `home` take now.
    pub fn others(&self, home: &Path) -> Elsewhere {
        let all = self.factories.lock();
        let others = all.iter().filter(|(at, _)| at.as_path() != home);
        let mut sum = others.fold(Elsewhere::default(), |sum, (_, used)| Elsewhere {
            builders: sum.builders + used.count(Kind::Builder),
            testers: sum.testers + used.count(Kind::Tester),
            cpu_cores: sum.cpu_cores + used.cpu_cores,
            memory_gb: sum.memory_gb + used.memory_gb,
        });
        (sum.cpu_cores, sum.memory_gb) = (limits::round(sum.cpu_cores), limits::round(sum.memory_gb));
        sum
    }

    /// Ends when the use of some factory has changed since this was called, also when it did before
    /// this is awaited.
    pub fn changed(&self) -> Notified<'_> {
        self.moved.notified()
    }

    /// Tells the factory of `home` what the others take, whenever that differs from what it heard
    /// last, until `stop`. What it does because of that wakes the others only if its own use changes.
    /// `heard` answers whether it took the news in; otherwise it is told again.
    pub async fn follow<F>(&self, home: &Path, stop: &CancellationToken, mut heard: impl FnMut(Elsewhere) -> F)
    where
        F: Future<Output = bool>,
    {
        let mut known = Elsewhere::default();
        loop {
            let changed = self.changed();
            let now = self.others(home);
            if now == known {
                tokio::select! {
                    () = stop.cancelled() => return,
                    () = changed => {}
                }
                continue;
            }
            let taken = tokio::select! {
                () = stop.cancelled() => return,
                taken = heard(now.clone()) => taken,
            };
            if taken {
                known = now;
                continue;
            }
            tokio::select! {
                () = stop.cancelled() => return,
                () = tokio::time::sleep(TELL_AGAIN) => {}
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ide_factory::UsagePart;
    use std::sync::Barrier;
    use std::sync::atomic::{AtomicU32, Ordering};

    const SOON: Duration = Duration::from_secs(20);

    fn orders() -> &'static Path {
        Path::new("/work/orders")
    }

    fn payments() -> &'static Path {
        Path::new("/work/payments")
    }

    fn usage(cpu: f64, memory: f64) -> Usage {
        let mut usage = ide_factory::State::new("p", "Orders", "web").usage;
        (usage.cpu_cores.used, usage.memory_gb.used) = (cpu, memory);
        usage
    }

    #[test]
    fn fifty_at_once_never_get_more_places_than_there_are() {
        let machine = Arc::new(Machine::default());
        let (inside, most_seen, went) = (AtomicU32::new(0), AtomicU32::new(0), AtomicU32::new(0));
        let ready = Barrier::new(50);
        std::thread::scope(|threads| {
            for n in 0..50 {
                let (machine, inside, most_seen, went, ready) = (&machine, &inside, &most_seen, &went, &ready);
                threads.spawn(move || {
                    let home = if n % 2 == 0 { orders() } else { payments() };
                    ready.wait();
                    for _ in 0..200 {
                        let Some(seat) = machine.enter(home, n, Kind::Builder, 3) else {
                            std::thread::yield_now();
                            continue;
                        };
                        most_seen.fetch_max(inside.fetch_add(1, Ordering::SeqCst) + 1, Ordering::SeqCst);
                        went.fetch_add(1, Ordering::SeqCst);
                        std::thread::yield_now();
                        inside.fetch_sub(1, Ordering::SeqCst);
                        drop(seat);
                    }
                });
            }
        });
        assert!(went.into_inner() > 0);
        assert!(most_seen.into_inner() <= 3);
        assert_eq!(machine.at_work(Kind::Builder), 0);
        assert!(machine.factories.lock().is_empty());
    }

    #[test]
    fn a_place_is_given_back_on_drop_and_on_panic() {
        let machine = Arc::new(Machine::default());
        let seat = machine.enter(orders(), 1, Kind::Builder, 1).unwrap();
        assert!(machine.enter(payments(), 1, Kind::Builder, 1).is_none());
        assert!(machine.enter(payments(), 1, Kind::Tester, 1).is_some(), "Testers are counted apart");
        drop(seat);
        let there = machine.clone();
        let broke = std::thread::spawn(move || {
            let _seat = there.enter(payments(), 1, Kind::Builder, 1).unwrap();
            panic!("the start breaks off");
        });
        assert!(broke.join().is_err());
        assert!(machine.enter(orders(), 2, Kind::Builder, 1).is_some());
    }

    #[test]
    fn a_task_has_one_place_however_often_it_starts() {
        let machine = Arc::new(Machine::default());
        let first = machine.enter(orders(), 1, Kind::Builder, 1).unwrap();
        let again = machine.enter(orders(), 1, Kind::Builder, 1).unwrap();
        assert_eq!(machine.at_work(Kind::Builder), 1);
        assert!(machine.enter(payments(), 1, Kind::Builder, 1).is_none(), "the same number is another task there");
        drop(first);
        assert_eq!(machine.at_work(Kind::Builder), 1);
        drop(again);
        assert_eq!(machine.at_work(Kind::Builder), 0);
    }

    #[test]
    fn each_factory_holds_the_sum_against_its_own_limit() {
        let machine = Arc::new(Machine::default());
        let _seats = [1, 2].map(|task| machine.enter(orders(), task, Kind::Builder, 3).unwrap());
        assert!(machine.enter(payments(), 1, Kind::Builder, 2).is_none());
        assert!(machine.enter(orders(), 3, Kind::Builder, 3).is_some());
    }

    #[test]
    fn the_others_never_hold_ones_own() {
        let machine = Arc::new(Machine::default());
        let _builder = machine.enter(orders(), 1, Kind::Builder, 3).unwrap();
        let _tester = machine.enter(payments(), 1, Kind::Tester, 3).unwrap();
        let mut measured = usage(5.0, 9.0);
        measured.parts.push(UsagePart {
            place: UsagePlace::Ide,
            name: "OpenIDEA".into(),
            task: None,
            member: None,
            role: None,
            cpu_cores: 1.0,
            memory_gb: 3.0,
            disk_gb: None,
            agents_cpu: None,
            agents_memory_gb: None,
        });
        machine.used(orders(), &measured);
        let there = Elsewhere { builders: 1, testers: 0, cpu_cores: 4.0, memory_gb: 6.0 };
        assert_eq!(machine.others(payments()), there);
        assert_eq!(machine.others(orders()), Elsewhere { testers: 1, ..Elsewhere::default() });
        machine.leave(orders());
        assert_eq!(machine.others(payments()), Elsewhere { builders: 1, ..Elsewhere::default() });
    }

    /// Waits until `is` says so.
    async fn until(what: &str, is: impl Fn() -> bool) {
        let end = std::time::Instant::now() + SOON;
        while !is() {
            assert!(std::time::Instant::now() < end, "{what}");
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn two_factories_do_not_wake_each_other_for_ever() {
        let machine = Arc::new(Machine::default());
        let stop = CancellationToken::new();
        let calls = [Arc::new(AtomicU32::new(0)), Arc::new(AtomicU32::new(0))];
        let mut followers = Vec::new();
        for (home, calls) in [orders(), payments()].into_iter().zip(&calls) {
            let (machine, stop, calls) = (machine.clone(), stop.clone(), calls.clone());
            followers.push(tokio::spawn(async move {
                let (at, count) = (machine.clone(), calls.clone());
                let heard = move |_| {
                    count.fetch_add(1, Ordering::SeqCst);
                    // It settles and says what it uses, which is what it was.
                    at.used(home, &usage(2.0, 4.0));
                    std::future::ready(true)
                };
                machine.follow(home, &stop, heard).await;
            }));
        }
        let heard = |i: usize| calls[i].load(Ordering::SeqCst);
        let seat = machine.enter(orders(), 1, Kind::Builder, 3).unwrap();
        until("both hear of the other's use", || heard(0) >= 1 && heard(1) >= 1).await;
        tokio::time::sleep(Duration::from_millis(200)).await;
        let settled = [heard(0), heard(1)];
        // Of the place and of the measured use at most, not of its own.
        assert!(settled[0] <= 1 && settled[1] <= 2, "{settled:?}");

        machine.used(orders(), &usage(2.0, 4.0));
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert_eq!([heard(0), heard(1)], settled, "nothing changed");

        drop(seat);
        until("the end is heard", || heard(1) > settled[1]).await;
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert_eq!([heard(0), heard(1)], [settled[0], settled[1] + 1]);
        stop.cancel();
        for follower in followers {
            tokio::time::timeout(SOON, follower).await.expect("it goes on after the stop").unwrap();
        }
    }

    #[tokio::test]
    async fn a_change_before_the_wait_is_not_missed() {
        let machine = Arc::new(Machine::default());
        let changed = machine.changed();
        let _seat = machine.enter(orders(), 1, Kind::Builder, 3).unwrap();
        tokio::time::timeout(SOON, changed).await.expect("it was missed");
    }
}
