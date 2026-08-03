package internal.apij.drafts;

import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.Controller;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.ResponseBody;

/**
 * 经典写法：@Controller + @ResponseBody + @RequestMapping(method = ...)，
 * 返回 ResponseEntity<T>，含敏感请求头。
 */
@Controller
@RequestMapping("/api/drafts/reports")
public class ReportController {

    /**
     * 报表列表（携带认证头）
     */
    @ResponseBody
    @RequestMapping(method = RequestMethod.GET)
    public List<ReportDto> list(
            @RequestHeader(name = "Authorization", required = false) String auth,
            @RequestHeader("X-Tenant-Id") String tenantId) {
        return List.of();
    }

    /**
     * 根据 ID 获取报表
     */
    @ResponseBody
    @RequestMapping(method = RequestMethod.GET, path = "/{id}")
    public ResponseEntity<ReportDto> get(@PathVariable String id) {
        return ResponseEntity.ok(new ReportDto());
    }

    /**
     * 创建报表（返回 201）
     */
    @ResponseBody
    @RequestMapping(method = RequestMethod.POST, consumes = "application/json")
    public ResponseEntity<ReportDto> create(@Valid @RequestBody ReportDto body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(body);
    }
}
