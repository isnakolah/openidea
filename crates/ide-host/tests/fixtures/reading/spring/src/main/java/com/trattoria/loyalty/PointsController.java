package com.trattoria.loyalty;

import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping(Routes.POINTS)
public class PointsController {
    @GetMapping("/{id}")
    public Points of(@PathVariable String id) {
        return new Points(id);
    }

    @RequestMapping(value = {"/add", "/give"}, method = RequestMethod.POST)
    public void add() {}
}
