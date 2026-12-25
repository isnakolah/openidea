package com.trattoria.loyalty;

import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;

@FeignClient(name = "payments", url = "${payments.url}")
public interface PaymentsClient {
    @GetMapping("/refunds/{id}")
    Refund refund(@PathVariable("id") String id);
}
