package internal.apij.drafts;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/**
 * 创建商品请求：包含必填、集合、Map 与枚举字段。
 */
public class ProductCreateRequest {

    @NotBlank
    private String sku;

    @NotBlank
    private String name;

    @Min(0)
    private BigDecimal price;

    private boolean inStock;

    @NotNull
    private List<String> tags;

    private Map<String, String> attributes;

    private ProductDto.Category category;

    public String getSku() {
        return sku;
    }

    public void setSku(String sku) {
        this.sku = sku;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public BigDecimal getPrice() {
        return price;
    }

    public void setPrice(BigDecimal price) {
        this.price = price;
    }

    public boolean isInStock() {
        return inStock;
    }

    public void setInStock(boolean inStock) {
        this.inStock = inStock;
    }

    public List<String> getTags() {
        return tags;
    }

    public void setTags(List<String> tags) {
        this.tags = tags;
    }

    public Map<String, String> getAttributes() {
        return attributes;
    }

    public void setAttributes(Map<String, String> attributes) {
        this.attributes = attributes;
    }

    public ProductDto.Category getCategory() {
        return category;
    }

    public void setCategory(ProductDto.Category category) {
        this.category = category;
    }
}
