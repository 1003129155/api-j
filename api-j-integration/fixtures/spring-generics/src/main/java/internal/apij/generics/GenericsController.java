package internal.apij.generics;

import com.acme.reporting.ExternalReportDto;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 泛型与序列化边界用例
 */
@RestController
@RequestMapping("/api/generics")
public class GenericsController {

    /** 未知包装类，载荷放在 List 里 */
    @GetMapping("/orders")
    public PageResult<OrderDto> listOrders() {
        return new PageResult<>();
    }

    /** 包装类名在硬编码表里，但声明的字段完全不同 */
    @GetMapping("/orders/{id}")
    public Result<OrderDto> getOrder(@PathVariable String id) {
        return new Result<>();
    }

    /** 嵌套泛型 */
    @GetMapping("/orders/paged")
    public Result<PageResult<OrderDto>> paged() {
        return new Result<>();
    }

    /** 泛型参数本身是集合 */
    @GetMapping("/orders/all")
    public Result<List<OrderDto>> all() {
        return new Result<>();
    }

    /** 泛型参数本身是 Map */
    @GetMapping("/orders/index")
    public Result<Map<String, OrderDto>> index() {
        return new Result<>();
    }

    /** 泛型请求体，类型变量需要传递到嵌套字段 */
    @PostMapping("/orders")
    public Result<String> create(@RequestBody Envelope<OrderDto> body) {
        return new Result<>();
    }

    /** 非泛型 DTO 携带泛型字段 */
    @GetMapping("/dashboard")
    public DashboardDto dashboard() {
        return new DashboardDto();
    }

    /** 无命名策略的 DTO */
    @GetMapping("/account")
    public AccountDto account() {
        return new AccountDto();
    }

    /** 载荷类型来自未被扫描的依赖，$ref 无法落地 */
    @GetMapping("/external")
    public Result<ExternalReportDto> external() {
        return new Result<>();
    }

    /** 具体子类，父类的类型参数只写在 extends 上 */
    @GetMapping("/orders/page")
    public OrderPage orderPage() {
        return new OrderPage();
    }

    /** 泛型子类，类型变量要穿过 extends 传给父类 */
    @GetMapping("/orders/cursor")
    public CursorPage<OrderDto> cursorPage() {
        return new CursorPage<>();
    }

    /** 载荷声明成接口，没有类体可读 */
    @GetMapping("/orders/view")
    public OrderView view() {
        return null;
    }
}
