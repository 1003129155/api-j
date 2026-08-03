package internal.apij.advanced;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;

/**
 * Feign 风格接口：路径与参数注解只写在接口上
 */
@RequestMapping("/api/advanced/orders")
public interface OrderApi {

    /**
     * 按 ID 查询订单
     */
    @GetMapping("/{id}")
    ReportDto getOrder(@PathVariable("id") Long id);

    /**
     * 创建订单
     */
    @PostMapping
    ReportDto createOrder(@RequestBody ReportDto request);
}
