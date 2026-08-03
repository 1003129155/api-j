package internal.apij.drafts;

import io.swagger.annotations.ApiModelProperty;

/**
 * 搜索结果 DTO：score 与 price 带范围约束。
 */
public class SearchResultDto {

    @ApiModelProperty(allowableValues = "range[0,100]")
    private int score;

    private String name;

    @ApiModelProperty(allowableValues = "range[0,1000000]")
    private int price;

    private boolean active;

    public int getScore() {
        return score;
    }

    public void setScore(int score) {
        this.score = score;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public int getPrice() {
        return price;
    }

    public void setPrice(int price) {
        this.price = price;
    }

    public boolean isActive() {
        return active;
    }

    public void setActive(boolean active) {
        this.active = active;
    }
}
