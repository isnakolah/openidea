//! Events, queues and topics: Azure Service Bus, RabbitMQ and Kafka, with the libraries over them, by the
//! names in the calls. What stays inside one program (Spring's `publishEvent`, MediatR) is none.

use super::plain::Plain;
use super::settings::Values;
use super::source::{Lang, Piece, Source, Span, last_word, placeholder, plain};
use super::values::Code;
use super::{Gathered, OPEN, Place};
use ide_factory::ConnectionKind;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Way {
    /// Puts into a queue or a topic.
    Puts,
    /// Takes from one.
    Takes,
    /// Tells that something happened.
    Tells,
    /// Wants to hear of it.
    Hears,
}

/// Where a call has the name.
#[derive(Clone, Copy)]
enum At {
    /// The n-th argument, or the one of that name.
    Arg(usize, &'static [&'static str]),
    /// A member of the object that is the first argument.
    Member(&'static str),
}

struct Rule {
    lang: &'static [Lang],
    /// The file speaks of one of these. Empty: the call says enough.
    needs: &'static [&'static str],
    call: &'static str,
    at: At,
    way: Way,
}

const CS: &[Lang] = &[Lang::CSharp];
const JS: &[Lang] = &[Lang::Script];
const JVM: &[Lang] = &[Lang::Java, Lang::Kotlin];
const PY: &[Lang] = &[Lang::Python];
const GO: &[Lang] = &[Lang::Go];

const fn rule(lang: &'static [Lang], needs: &'static [&'static str], call: &'static str, at: At, way: Way) -> Rule {
    Rule { lang, needs, call, at, way }
}

const BUS_CS: &[&str] = &["Azure.Messaging.ServiceBus", "ServiceBusClient"];
const KAFKA_CS: &[&str] = &["Confluent.Kafka"];
const RABBIT_CS: &[&str] = &["RabbitMQ"];
const BUS_JS: &[&str] = &["@azure/service-bus"];
const RABBIT_JS: &[&str] = &["amqplib", "amqp-connection-manager"];
const KAFKA_JS: &[&str] = &["kafkajs"];
const BUS_PY: &[&str] = &["azure.servicebus"];
const RABBIT_PY: &[&str] = &["pika"];
const KAFKA_PY: &[&str] = &["kafka"];
const RABBIT_GO: &[&str] = &["amqp"];
const BUS_GO: &[&str] = &["azservicebus"];

const RULES: &[Rule] = &[
    rule(CS, BUS_CS, "CreateSender", At::Arg(0, &["queueOrTopicName"]), Way::Puts),
    rule(CS, BUS_CS, "CreateProcessor", At::Arg(0, &["queueName", "topicName"]), Way::Takes),
    rule(CS, BUS_CS, "CreateSessionProcessor", At::Arg(0, &["queueName", "topicName"]), Way::Takes),
    rule(CS, BUS_CS, "CreateReceiver", At::Arg(0, &["queueName", "topicName"]), Way::Takes),
    rule(CS, KAFKA_CS, "ProduceAsync", At::Arg(0, &["topic"]), Way::Puts),
    rule(CS, KAFKA_CS, "Produce", At::Arg(0, &["topic"]), Way::Puts),
    rule(CS, KAFKA_CS, "Subscribe", At::Arg(0, &["topic", "topics"]), Way::Takes),
    rule(CS, RABBIT_CS, "BasicConsume", At::Arg(0, &["queue"]), Way::Takes),
    rule(CS, RABBIT_CS, "BasicConsumeAsync", At::Arg(0, &["queue"]), Way::Takes),
    rule(JS, BUS_JS, "createSender", At::Arg(0, &[]), Way::Puts),
    rule(JS, BUS_JS, "createReceiver", At::Arg(0, &[]), Way::Takes),
    rule(JS, RABBIT_JS, "sendToQueue", At::Arg(0, &[]), Way::Puts),
    rule(JS, RABBIT_JS, "consume", At::Arg(0, &[]), Way::Takes),
    rule(JS, KAFKA_JS, "send", At::Member("topic"), Way::Puts),
    rule(JS, KAFKA_JS, "subscribe", At::Member("topic"), Way::Takes),
    rule(JS, KAFKA_JS, "subscribe", At::Member("topics"), Way::Takes),
    rule(JVM, &["KafkaTemplate"], "send", At::Arg(0, &[]), Way::Puts),
    rule(JVM, &["RabbitTemplate", "JmsTemplate", "AmqpTemplate"], "convertAndSend", At::Arg(0, &[]), Way::Puts),
    rule(PY, BUS_PY, "get_queue_sender", At::Arg(0, &["queue_name"]), Way::Puts),
    rule(PY, BUS_PY, "get_topic_sender", At::Arg(0, &["topic_name"]), Way::Puts),
    rule(PY, BUS_PY, "get_queue_receiver", At::Arg(0, &["queue_name"]), Way::Takes),
    rule(PY, BUS_PY, "get_subscription_receiver", At::Arg(0, &["topic_name"]), Way::Takes),
    rule(PY, RABBIT_PY, "basic_consume", At::Arg(0, &["queue"]), Way::Takes),
    rule(PY, KAFKA_PY, "KafkaConsumer", At::Arg(0, &[]), Way::Takes),
    rule(PY, KAFKA_PY, "subscribe", At::Arg(0, &["topics"]), Way::Takes),
    rule(PY, KAFKA_PY, "produce", At::Arg(0, &["topic"]), Way::Puts),
    rule(PY, KAFKA_PY, "send", At::Arg(0, &["topic"]), Way::Puts),
    rule(PY, KAFKA_PY, "send_and_wait", At::Arg(0, &["topic"]), Way::Puts),
    rule(GO, RABBIT_GO, "Consume", At::Arg(0, &[]), Way::Takes),
    rule(GO, BUS_GO, "NewSender", At::Arg(0, &[]), Way::Puts),
    rule(GO, BUS_GO, "NewReceiverForQueue", At::Arg(0, &[]), Way::Takes),
    rule(GO, BUS_GO, "NewReceiverForSubscription", At::Arg(0, &[]), Way::Takes),
];

/// `[ServiceBusTrigger("invoices")]`, `@KafkaListener(topics = "invoices")`.
const MARKS: &[(&str, &[&str], Way)] = &[
    ("ServiceBusTrigger", &["queueName", "topicName"], Way::Takes),
    ("QueueTrigger", &["queueName"], Way::Takes),
    ("KafkaTrigger", &[], Way::Takes),
    ("RabbitMQTrigger", &["queueName"], Way::Takes),
    ("ServiceBusOutput", &["queueOrTopicName"], Way::Puts),
    ("QueueOutput", &["queueName"], Way::Puts),
    ("KafkaListener", &["topics"], Way::Takes),
    ("RabbitListener", &["queues"], Way::Takes),
    ("JmsListener", &["destination"], Way::Takes),
];

/// Libraries of C# whose messages are types and leave the program.
const BUSES: &[&str] =
    &["MassTransit", "NServiceBus", "Rebus", "Wolverine", "IEventBus", "IIntegrationEvent", "EasyNetQ"];

/// Libraries of scripts with one word for both ends, besides those that give a channel.
const INSIDE: &[&str] = &["rxjs", "zustand", "redux", "mobx"];

pub(super) fn read(code: &Code, file: usize, values: &Values, out: &mut Gathered<'_>) {
    let source = &code.sources[file];
    for call in &source.calls {
        let name = source.name(call);
        for rule in RULES.iter().filter(|r| r.call == name && r.lang.contains(&source.lang)) {
            if !source.mentions(rule.needs) {
                continue;
            }
            let args = source.args_of(call);
            let written = match rule.at {
                At::Arg(n, names) => source.named_among(&args, names).or_else(|| source.positional(&args, n)),
                At::Member(name) => {
                    let members = args.first().and_then(|a| source.members(*a)).unwrap_or_default();
                    source.named_among(&members, &[name])
                }
            };
            // `producer.send(record)` of Java and `send(message)` have no name to read.
            let Some(written) = written else { continue };
            channel(code, file, written, call.name.0, rule.way, values, out);
        }
        published(code, file, call, values, out);
    }
    for mark in source.marked.iter().flat_map(|m| &m.marks) {
        let Some((_, names, way)) = MARKS.iter().find(|(n, ..)| *n == mark.name) else { continue };
        let args = mark.args.map(|a| source.args(a.0, a.1)).unwrap_or_default();
        let written = source.positional(&args, 0).or_else(|| source.named_among(&args, names));
        if let Some(written) = written {
            channel(code, file, written, mark.at, *way, values, out);
        }
    }
    if source.lang == Lang::CSharp && source.mentions(BUSES) {
        handled(source, out);
    }
    if source.lang == Lang::Go && source.mentions(&["kafka-go"]) {
        kafka_go(code, file, values, out);
    }
}

/// `Publish(new OrderPlaced(…))`, `Publish<OrderPlaced>(…)`, `publish("OrderPlaced", …)`,
/// `subscribe("OrderPlaced", …)`, and RabbitMQ's exchanges.
fn published(code: &Code, file: usize, call: &super::source::Call, values: &Values, out: &mut Gathered<'_>) {
    let source = &code.sources[file];
    let name = source.name(call);
    let args = source.args_of(call);
    let first = args.first().copied();
    match (source.lang, name) {
        (Lang::CSharp, "BasicPublish" | "BasicPublishAsync") if source.mentions(RABBIT_CS) => {
            let exchange = source.named_among(&args, &["exchange"]).or_else(|| source.positional(&args, 0));
            let key = source.named_among(&args, &["routingKey"]).or_else(|| source.positional(&args, 1));
            exchanged(code, file, exchange, key, call.name.0, values, out);
        }
        (Lang::Python, "basic_publish") if source.mentions(RABBIT_PY) => {
            let exchange = source.named_among(&args, &["exchange"]).or_else(|| source.positional(&args, 0));
            let key = source.named_among(&args, &["routing_key"]).or_else(|| source.positional(&args, 1));
            exchanged(code, file, exchange, key, call.name.0, values, out);
        }
        (Lang::Go, "Publish" | "PublishWithContext") if source.mentions(RABBIT_GO) => {
            let skipped = usize::from(name == "PublishWithContext");
            exchanged(code, file, args.get(skipped).copied(), args.get(skipped + 1).copied(), call.name.0, values, out);
        }
        (Lang::Script, "publish") if source.mentions(RABBIT_JS) => {
            exchanged(code, file, first, args.get(1).copied(), call.name.0, values, out);
        }
        (Lang::CSharp, "Publish" | "PublishAsync") if source.mentions(BUSES) => {
            let kind = match call.generic {
                Some(generic) => Some(last_word(source.slice(generic)).to_owned()),
                None => first.and_then(|a| made_type(source, a, call.name.0)),
            };
            let place = Place::Code(source, call.name.0);
            // A type nobody can see here is no event of this repository.
            if let Some(kind) = kind.filter(|k| is_type(k)) {
                give(ConnectionKind::Event, Way::Tells, &kind, place, Vec::new(), out);
            }
        }
        (Lang::Script, "publish" | "subscribe") if !source.mentions(INSIDE) && !source.mentions(KAFKA_JS) => {
            let way = if name == "publish" { Way::Tells } else { Way::Hears };
            let Some(first) = first else { return };
            // `subscribe(callback)` and `publish(message)` name nothing.
            if source.literal_at(first.0).is_none() && plain(&code.pieces(file, first)).is_none() {
                return;
            }
            // Nor does a function that is written out: `subscribe(e => …)`.
            for (event, hints) in names(code, file, first, values) {
                give(ConnectionKind::Event, way, &event, Place::Code(source, call.name.0), hints, out);
            }
        }
        _ => {}
    }
}

/// RabbitMQ: without an exchange the key is the queue.
fn exchanged(
    code: &Code,
    file: usize,
    exchange: Option<Span>,
    key: Option<Span>,
    at: usize,
    values: &Values,
    out: &mut Gathered<'_>,
) {
    let Some(exchange) = exchange else { return };
    let direct = code.text(file, exchange).is_some_and(|e| e.is_empty());
    let Some(written) = (if direct { key } else { Some(exchange) }) else { return };
    channel(code, file, written, at, Way::Puts, values, out);
}

/// The type of what is published: `new OrderPlaced(…)`, or a name that has one value and that is it.
fn made_type(source: &Source, span: Span, at: usize) -> Option<String> {
    let text = source.slice(span);
    if let Some(rest) = text.strip_prefix("new ") {
        let end = rest.find(['(', '{', '<']).unwrap_or(rest.len());
        return Some(last_word(&rest[..end]).to_owned());
    }
    if !super::values::is_name(text) {
        return None;
    }
    match source.assigned_at(text, at, false) {
        super::source::Found::One(value) if source.slice(value).starts_with("new ") => made_type(source, value, at),
        _ => None,
    }
}

fn is_type(name: &str) -> bool {
    // `T` is a type somebody else fills in.
    name.len() > 2 && name.starts_with(char::is_uppercase) && !matches!(name, "Object" | "TEvent" | "TMessage")
}

/// `class X : IConsumer<OrderPlaced>`.
fn handled(source: &Source, out: &mut Gathered<'_>) {
    for class in &source.classes {
        let bases = source.slice(class.bases);
        for handler in
            ["IConsumer<", "IHandleMessages<", "IIntegrationEventHandler<", "IEventHandler<", "IAmStartedByMessages<"]
        {
            for (at, _) in bases.match_indices(handler) {
                let after = &bases[at + handler.len()..];
                let Some(end) = after.find('>') else { continue };
                let kind = last_word(&after[..end]);
                // `IConsumer<Batch<OrderPlaced>>` ends at the inner one.
                if is_type(kind) {
                    let place = Place::Code(source, class.bases.0 + at);
                    give(ConnectionKind::Event, Way::Hears, kind, place, Vec::new(), out);
                }
            }
        }
    }
}

/// `kafka.Writer{Topic: "x"}` puts, `kafka.ReaderConfig{Topic: "x"}` takes.
fn kafka_go(code: &Code, file: usize, values: &Values, out: &mut Gathered<'_>) {
    let source = &code.sources[file];
    for (start, way) in
        [("kafka.Writer{", Way::Puts), ("kafka.WriterConfig{", Way::Puts), ("kafka.ReaderConfig{", Way::Takes)]
    {
        for (at, _) in source.code.match_indices(start) {
            let members = source.object_at(at + start.len() - 1).unwrap_or_default();
            if let Some(topic) = source.named_among(&members, &["Topic"]) {
                channel(code, file, topic, topic.0, way, values, out);
            }
        }
    }
}

fn channel(code: &Code, file: usize, written: Span, at: usize, way: Way, values: &Values, out: &mut Gathered<'_>) {
    let source = &code.sources[file];
    for (name, hints) in names(code, file, written, values) {
        give(ConnectionKind::Queue, way, &name, Place::Code(source, at), hints, out);
    }
}

/// The names an argument gives, one or a list, and what is known where a name is open.
fn names(code: &Code, file: usize, written: Span, values: &Values) -> Vec<(String, Vec<String>)> {
    if let Some(all) = code.texts(file, written) {
        return all.into_iter().filter(|n| !n.trim().is_empty()).map(|n| of_text(&n, values)).collect();
    }
    let pieces = code.pieces(file, written);
    let mut hints = Vec::new();
    let mut name = String::new();
    for piece in &pieces {
        match piece {
            Piece::Text(text) => name.push_str(text),
            Piece::Hole(_) => name.push_str(OPEN),
            Piece::Setting(key, fallback) => {
                hints.push(key.clone());
                // The fallback is one value of several when a file says another.
                match values.name(key).or_else(|| fallback.clone()) {
                    Some(value) => name.push_str(&value),
                    None => name.push_str(OPEN),
                }
            }
        }
    }
    vec![(name, hints)]
}

/// `${queues.invoices}` of Spring and `%InvoicesQueue%` of Azure Functions are settings.
fn of_text(text: &str, values: &Values) -> (String, Vec<String>) {
    let key = placeholder(text).or_else(|| Some(text.strip_prefix('%')?.strip_suffix('%')?.to_owned()));
    match key {
        Some(key) => (values.name(&key).unwrap_or_else(|| OPEN.to_owned()), vec![key]),
        None if text.contains("${") || text.contains("#{") => (OPEN.to_owned(), Vec::new()),
        None => (text.to_owned(), Vec::new()),
    }
}

fn give(kind: ConnectionKind, way: Way, name: &str, place: Place<'_>, hints: Vec<String>, out: &mut Gathered<'_>) {
    match way {
        Way::Puts | Way::Hears => out.uses(kind, name, place, hints),
        // What somebody takes from is open only here: it can't be said what is provided.
        Way::Takes | Way::Tells => out.provides(kind, name, place),
    }
}

/// Queues and topics that Terraform or Bicep makes.
pub(super) fn declared(plain: &Plain, out: &mut Gathered<'_>) {
    if plain.path.ends_with(".tf") {
        const KINDS: &[&str] = &[
            "azurerm_servicebus_queue",
            "azurerm_servicebus_topic",
            "azurerm_storage_queue",
            "kafka_topic",
            "rabbitmq_queue",
            "confluent_kafka_topic",
        ];
        let mut inside = false;
        let mut at = 0;
        for line in plain.text.split_inclusive('\n') {
            let start = at;
            at += line.len();
            let text = line.trim();
            if let Some(rest) = text.strip_prefix("resource \"") {
                inside = rest.split('"').next().is_some_and(|k| KINDS.contains(&k));
            } else if inside
                && let Some((key, value)) = text.split_once('=')
                && matches!(key.trim(), "name" | "topic_name")
            {
                inside = false;
                let value = value.trim().trim_matches('"');
                if !value.contains(['$', '.', '(']) {
                    out.provides(ConnectionKind::Queue, value, Place::Plain(plain, start));
                }
            }
        }
    } else if plain.path.ends_with(".bicep") {
        for kind in ["/queues@", "/topics@"] {
            for (at, _) in plain.text.match_indices(kind) {
                let rest = &plain.text[at..];
                let Some(name) = rest.find("name: '").map(|n| at + n + 7) else { continue };
                // The name of the next resource is not of this one.
                if plain.text[at + 1..name].contains("resource ") {
                    continue;
                }
                let value = plain.text[name..].split('\'').next().unwrap_or("");
                let last = value.rsplit('/').next().unwrap_or(value);
                if !last.contains('$') && !last.contains('}') {
                    out.provides(ConnectionKind::Queue, last, Place::Plain(plain, name));
                }
            }
        }
    }
}
