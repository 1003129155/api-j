package internal.apij.drafts;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 枚举查询参数 + Cookie 参数 + 嵌套 record DTO 场景。
 */
@RestController
@RequestMapping(path = "/api/drafts/orders", produces = "application/json")
public class OrderController {

    /**
     * 按状态查询订单（Cookie 参数不应进入生成测试）
     */
    @GetMapping
    public List<OrderDto> list(
            @RequestParam(required = false) OrderStatus status,
            @CookieValue(name = "session", required = false) String session) {
        return List.of();
    }

    /**
     * 创建订单
     */
    @PostMapping(consumes = "application/json")
    @ResponseStatus(HttpStatus.CREATED)
    public OrderDto create(@Valid @RequestBody CreateOrderRequest request) {
        return new OrderDto();
    }

    public record CreateOrderRequest(
            @NotBlank String customerId,
            @NotNull List<OrderItemDto> items) {
    }

    public record OrderDto(
            @NotBlank String orderId,
            OrderStatus status,
            List<OrderItemDto> items) {
    }

    public record OrderItemDto(
            @NotBlank String productId,
            int quantity) {
    }
}
