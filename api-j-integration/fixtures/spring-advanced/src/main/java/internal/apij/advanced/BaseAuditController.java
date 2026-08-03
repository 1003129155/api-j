package internal.apij.advanced;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;

/**
 * 基类持有 basePath 与一个映射方法，子类都不重复声明
 */
@RequestMapping("/api/advanced/audit")
public abstract class BaseAuditController {

    /**
     * 健康检查
     */
    @GetMapping("/ping")
    public String ping() {
        return "pong";
    }
}
