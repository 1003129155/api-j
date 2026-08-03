package internal.apij.advanced;

import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 子类没有自己的 @RequestMapping
 */
@RestController
public class AuditController extends BaseAuditController {

    /**
     * 查询审计记录
     */
    @GetMapping("/entries")
    public List<String> entries() {
        return List.of();
    }
}
