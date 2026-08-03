package internal.apij.drafts;

import jakarta.validation.Valid;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * 泛型分页、Map 返回值与嵌套 DTO 场景。
 */
@RestController
@RequestMapping(path = "/api/drafts/products", produces = MediaType.APPLICATION_JSON_VALUE)
public class ProductController {

    /**
     * 分页查询商品
     */
    @GetMapping
    public PageResponse<ProductDto> list(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "10") int size) {
        return new PageResponse<>(0, "ok", List.of(), 0, page, size);
    }

    /**
     * 根据 SKU 获取商品
     */
    @GetMapping("/{sku}")
    public ProductDto get(@PathVariable String sku) {
        return new ProductDto();
    }

    /**
     * 创建商品
     */
    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    public ProductDto create(@Valid @RequestBody ProductCreateRequest request) {
        return new ProductDto();
    }

    /**
     * 按状态统计商品数量
     */
    @GetMapping("/stats")
    public Map<String, Long> stats() {
        return Map.of();
    }
}
