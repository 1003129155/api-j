package internal.apij.fixture;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class GoodController {
    @GetMapping("/health")
    public String health() {
        return "ok";
    }
}
