package samples;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentSkipListMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Products and their stock, kept in memory. `evals/flows` plants bugs in it. */
@RestController
@RequestMapping("/api/products")
public class ProductController {
    public record Product(int id, String name, int stock) {}

    public record NewProduct(String name, int stock) {}

    public record Amount(int amount) {}

    static class Problem extends RuntimeException {
        final HttpStatus status;

        Problem(HttpStatus status, String code) {
            super(code);
            this.status = status;
        }
    }

    private final Map<Integer, Product> products = new ConcurrentSkipListMap<>();
    private final AtomicInteger ids = new AtomicInteger();

    private Product find(int id) {
        Product product = products.get(id);
        if (product == null) throw new Problem(HttpStatus.NOT_FOUND, "product.not_found");
        return product;
    }

    private static void check(NewProduct given) {
        if (given.name() == null || given.name().isBlank()) throw new Problem(HttpStatus.BAD_REQUEST, "name.required");
        if (given.stock() < 0) throw new Problem(HttpStatus.BAD_REQUEST, "stock.negative");
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Product create(@RequestBody NewProduct given) {
        check(given);
        Product product = new Product(ids.incrementAndGet(), given.name(), given.stock());
        products.put(product.id(), product);
        return product;
    }

    @GetMapping
    public List<Product> list(@RequestParam(required = false) Boolean inStock) {
        return products.values().stream().filter(p -> inStock == null || inStock == (p.stock() > 0)).toList();
    }

    @GetMapping("/{id}")
    public Product get(@PathVariable int id) {
        return find(id);
    }

    @PutMapping("/{id}")
    public Product update(@PathVariable int id, @RequestBody NewProduct given) {
        find(id);
        check(given);
        Product product = new Product(id, given.name(), given.stock());
        products.put(id, product);
        return product;
    }

    @PostMapping("/{id}/sell")
    public Product sell(@PathVariable int id, @RequestBody Amount given) {
        Product product = find(id);
        if (given.amount() > product.stock()) throw new Problem(HttpStatus.CONFLICT, "stock.too_low");
        Product left = new Product(id, product.name(), product.stock() - given.amount());
        products.put(id, left);
        return left;
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable int id) {
        products.remove(find(id).id());
    }

    @ExceptionHandler(Problem.class)
    ResponseEntity<Map<String, String>> problem(Problem e) {
        return ResponseEntity.status(e.status).body(Map.of("code", e.getMessage()));
    }
}
