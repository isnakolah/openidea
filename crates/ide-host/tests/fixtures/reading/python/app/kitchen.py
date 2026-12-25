import pika

QUEUE = "kitchen"


def listen(channel):
    channel.basic_consume(queue=QUEUE, on_message_callback=print)
    channel.basic_publish(exchange="", routing_key="invoices", body=b"1")
