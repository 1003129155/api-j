package internal.apij.drafts;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 边界断言密集场景：查询参数与响应字段同名 → eq；仅有查询参数 → 走范围 between。
 */
@RestController
@RequestMapping("/api/drafts/search")
public class SearchController {

    /**
     * 搜索：score 参数与响应字段同名 → 边界 eq
     */
    @GetMapping
    public SearchResultDto search(
            @RequestParam(required = false) String q,
            @RequestParam(defaultValue = "50") int score) {
        return new SearchResultDto();
    }

    /**
     * 按名称搜索：name 参数与响应字段同名 → 边界 eq
     */
    @GetMapping("/by-name")
    public SearchResultDto byName(@RequestParam String name) {
        return new SearchResultDto();
    }

    /**
     * 按价格搜索：price 参数与响应字段同名 → 边界 eq
     */
    @GetMapping("/by-price")
    public SearchResultDto byPrice(@RequestParam(defaultValue = "99") int price) {
        return new SearchResultDto();
    }

    /**
     * 范围搜索：参数与响应字段不同名 → 走 score 的 range 边界 between
     */
    @GetMapping("/range")
    public SearchResultDto range(@RequestParam(required = false) String q) {
        return new SearchResultDto();
    }
}
