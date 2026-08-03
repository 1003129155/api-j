package internal.apij.drafts;

import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 基础类型返回值：String、Map 与 void（204）。
 */
@RestController
@RequestMapping("/api/drafts")
public class HealthController {

    /**
     * 健康检查（字符串返回）
     */
    @GetMapping("/health")
    public String health() {
        return "ok";
    }

    /**
     * 状态详情（Map 返回）
     */
    @GetMapping("/health/status")
    public Map<String, String> status() {
        return Map.of("status", "UP");
    }

    /**
     * Ping（无返回体）
     */
    @GetMapping("/ping")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void ping() {
    }
}
