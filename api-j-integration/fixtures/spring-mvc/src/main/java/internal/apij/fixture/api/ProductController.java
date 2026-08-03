package internal.apij.fixture.api;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.math.BigDecimal;
import java.util.List;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;

/**
 * Springdoc (OpenAPI 3) 注解覆盖测试
 */
@RestController
@RequestMapping(path = "/api/products", produces = MediaType.APPLICATION_JSON_VALUE)
@Tag(name = "商品管理", description = "商品 CRUD 接口")
public class ProductController {

    @GetMapping
    @Operation(summary = "查询商品列表", description = "支持分页和关键词搜索")
    public List<ProductDto> listProducts(
            @Parameter(description = "页码", example = "0") @RequestParam(defaultValue = "0") int page,
            @Parameter(description = "每页数量", example = "20") @RequestParam(defaultValue = "20") int size,
            @Parameter(description = "搜索关键词", required = false) @RequestParam(required = false) String keyword) {
        return List.of();
    }

    @GetMapping("/{id}")
    @Operation(summary = "获取商品详情")
    public ProductDto getProduct(
            @Parameter(description = "商品ID", required = true, example = "42") @PathVariable Long id) {
        return new ProductDto();
    }

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    @Operation(summary = "创建商品", description = "新增一个商品到目录")
    public ProductDto createProduct(@Valid @RequestBody CreateProductRequest request) {
        return new ProductDto();
    }

    // ─── DTOs with @Schema ───────────────────────────────────────

    @Schema(description = "商品数据传输对象")
    public static class ProductDto {
        @Schema(description = "商品ID", example = "42")
        private Long id;

        @Schema(description = "商品名称", requiredMode = Schema.RequiredMode.REQUIRED)
        private String name;

        @Schema(description = "商品价格", example = "99.99")
        private BigDecimal price;

        @Schema(description = "商品状态", allowableValues = {"ACTIVE", "INACTIVE", "DISCONTINUED"})
        private String status;

        @Schema(hidden = true)
        private String internalCode;
    }

    @Schema(description = "创建商品请求")
    public record CreateProductRequest(
            @NotBlank @Schema(description = "商品名称") String name,
            @NotNull @Schema(description = "价格", example = "29.99") BigDecimal price,
            @Schema(description = "分类ID") Long categoryId) {
    }
}
