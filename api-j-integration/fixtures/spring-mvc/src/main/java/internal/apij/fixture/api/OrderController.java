package internal.apij.fixture.api;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;

/**
 * 订单管理接口（中文注释覆盖测试）
 */
@RestController
@RequestMapping(path = "/api/orders", produces = MediaType.APPLICATION_JSON_VALUE)
public class OrderController {

    /**
     * 分页查询订单列表
     */
    @GetMapping
    public PageResponse<OrderDto> listOrders(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) OrderStatus status) {
        return new PageResponse<>(0, "ok", List.of(), 0, page, size);
    }

    /**
     * 根据 ID 获取订单详情
     */
    @GetMapping("/{orderId}")
    public OrderDto getOrder(@PathVariable String orderId) {
        return new OrderDto();
    }

    /**
     * 创建新订单（复杂嵌套 DTO）
     */
    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    public OrderDto createOrder(@Valid @RequestBody CreateOrderRequest request) {
        return new OrderDto();
    }

    /**
     * 批量更新订单状态
     */
    @PutMapping("/batch-status")
    public Map<String, OrderStatus> batchUpdateStatus(@RequestBody Map<String, OrderStatus> statusMap) {
        return statusMap;
    }

    // ─── DTOs ────────────────────────────────────────────────────

    /** 订单数据传输对象 */
    public static class OrderDto {
        @NotBlank
        private String orderId;
        @NotNull
        private OrderStatus status;
        private BigDecimal totalAmount;
        private LocalDateTime createdAt;
        private List<OrderItemDto> items;
        private Address shippingAddress;
    }

    /** 订单项 */
    public static class OrderItemDto {
        @NotBlank
        private String productId;
        private String productName;
        private int quantity;
        private BigDecimal unitPrice;
    }

    /** 创建订单请求 */
    public record CreateOrderRequest(
            @NotBlank String customerId,
            @NotNull List<OrderItemDto> items,
            @NotNull Address shippingAddress,
            Map<String, String> metadata) {
    }
}
