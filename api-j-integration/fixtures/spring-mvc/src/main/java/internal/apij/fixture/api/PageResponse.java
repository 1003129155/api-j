package internal.apij.fixture.api;

import java.util.List;

/**
 * 通用分页响应包装（泛型 T 为数据项类型）
 * @param <T> 数据项类型
 */
public class PageResponse<T> {
    private int code;
    private String message;
    private List<T> data;
    private long total;
    private int page;
    private int size;

    public PageResponse() {}

    public PageResponse(int code, String message, List<T> data, long total, int page, int size) {
        this.code = code;
        this.message = message;
        this.data = data;
        this.total = total;
        this.page = page;
        this.size = size;
    }

    public int getCode() { return code; }
    public String getMessage() { return message; }
    public List<T> getData() { return data; }
    public long getTotal() { return total; }
    public int getPage() { return page; }
    public int getSize() { return size; }
}
