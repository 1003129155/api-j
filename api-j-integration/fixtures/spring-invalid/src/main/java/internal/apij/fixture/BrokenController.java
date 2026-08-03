package internal.apij.fixture;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class BrokenController {
    @GetMapping("/broken")
    public String broken( {
        return "broken";
    }
}
