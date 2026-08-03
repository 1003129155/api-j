package internal.apij.drafts;

import io.swagger.annotations.ApiModelProperty;
import jakarta.validation.constraints.NotBlank;

/**
 * 报表 DTO：score 带范围约束，用于边界断言（between）。
 */
public class ReportDto {

    @NotBlank
    private String id;

    private String title;

    @ApiModelProperty(allowableValues = "range[0,100]")
    private int score;

    private boolean published;

    public String getId() {
        return id;
    }

    public void setId(String id) {
        this.id = id;
    }

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
    }

    public int getScore() {
        return score;
    }

    public void setScore(int score) {
        this.score = score;
    }

    public boolean isPublished() {
        return published;
    }

    public void setPublished(boolean published) {
        this.published = published;
    }
}
