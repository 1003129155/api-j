package internal.apij.advanced;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 多路径、多方法与参数绑定覆盖测试
 */
@RestController
@RequestMapping("/api/advanced")
public class MultiRouteController {

    /**
     * 查询用户（同一方法暴露两个路径）
     */
    @GetMapping({"/users", "/v2/users"})
    public List<String> listUsers(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(required = false) List<Long> ids,
            @RequestParam(required = false) AdvancedStatus status,
            @CookieValue("session") String session,
            @RequestParam @DateTimeFormat(pattern = "yyyy-MM-dd") LocalDate from,
            @RequestParam Optional<String> keyword) {
        return List.of();
    }

    /**
     * 切换状态（同一方法映射到两个 HTTP 方法）
     */
    @RequestMapping(value = "/toggle", method = {RequestMethod.PUT, RequestMethod.PATCH})
    public void toggle() {
    }

    /**
     * 创建报表（XML 请求与响应）
     */
    @PostMapping(
            value = "/reports",
            consumes = MediaType.APPLICATION_XML_VALUE,
            produces = MediaType.APPLICATION_XML_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    public ReportDto createReport(@RequestBody ReportDto report) {
        return report;
    }

    /**
     * 删除报表（204 无响应体）
     */
    @DeleteMapping("/reports/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteReport(@PathVariable String id) {
    }
}
