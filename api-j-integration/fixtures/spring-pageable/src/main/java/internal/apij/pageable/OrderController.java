package internal.apij.pageable;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 分页订单接口 —— 真实项目中最常见的一类写法。
 *
 * 注意：这个文件刻意使用了若干种"框架注入参数 / 流式返回 / 泛型分页"写法，
 * 用于验证 api-J 分析器能否正确识别并生成 OpenAPI 测试文件。
 */
@RestController
@RequestMapping("/api/orders")
public class OrderController {

    /**
     * 分页查询订单
     * <p>
     * 参数 Pageable 由 Spring Data 自动注入（page/size/sort），
     * 返回 Page&lt;OrderDto&gt;。
     */
    @GetMapping
    public Page<OrderDto> list(Pageable pageable) {
        return null;
    }

    /**
     * 按筛选条件查询（所有 query 参数收集进 Map）
     */
    @GetMapping("/filter")
    public List<OrderDto> filter(@RequestParam Map<String, String> filters) {
        return null;
    }

    /**
     * 创建订单，返回 201 Created
     */
    @PostMapping
    public ResponseEntity<OrderDto> create(@RequestBody OrderDto order) {
        return ResponseEntity.status(HttpStatus.CREATED).body(order);
    }

    /**
     * 按订单号查询
     */
    @GetMapping("/{id}")
    public ResponseEntity<OrderDto> get(@PathVariable Long id) {
        return ResponseEntity.ok(null);
    }

    /**
     * 按区域 + 订单号查询（@PathVariable Map 捕获所有路径变量）
     */
    @GetMapping("/{region}/{orderNo}")
    public ResponseEntity<OrderDto> find(@PathVariable Map<String, String> vars) {
        return null;
    }

    /**
     * 删除订单
     */
    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        return ResponseEntity.noContent().build();
    }
}
