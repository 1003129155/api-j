package internal.apij.advanced;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 与 NestedFirstController 声明了同名的内部 DTO
 */
@RestController
@RequestMapping("/api/advanced/other")
public class OtherNestedController {

    /** 共享 DTO（同名但结构不同） */
    public static class SharedDto {
        private long otherField;
    }

    /**
     * 返回同名内部 DTO
     */
    @GetMapping("/shared")
    public SharedDto shared() {
        return new SharedDto();
    }
}
