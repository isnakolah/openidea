package com.trattoria.loyalty;

import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.client.RestTemplate;

class Invoices {
    private final RestTemplate rest;
    private final String payments;

    Invoices(RestTemplate rest, @Value("${payments.url}") String payments) {
        this.rest = rest;
        this.payments = payments;
    }

    @RabbitListener(queues = "${queues.invoices}")
    void take(String id) {
        rest.postForObject(payments + "/charges/" + id, null, Void.class);
        rest.exchange("/points" + id, HttpMethod.PUT, null, Void.class);
    }
}
