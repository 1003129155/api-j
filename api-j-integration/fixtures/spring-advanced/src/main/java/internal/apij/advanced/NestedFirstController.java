package internal.apij.advanced;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 内部类声明在所有方法之前
 */
@RestController
@RequestMapping("/api/advanced/nested")
public class NestedFirstController {

    /** 共享 DTO（与另一个控制器同名） */
    public static class SharedDto {
        private String nestedFirstField;
    }

    /**
     * 内部类之后声明的接口
     */
    @GetMapping("/after-inner-class")
    public SharedDto afterInnerClass() {
        return new SharedDto();
    }
}
