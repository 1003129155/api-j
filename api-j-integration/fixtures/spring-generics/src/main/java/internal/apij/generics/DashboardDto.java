package internal.apij.generics;

/**
 * A plain, non-generic DTO carrying parameterised fields. Field types went
 * through a different code path than return types, so a fix that only touches
 * responses leaves these two wrong.
 */
public class DashboardDto {
    private PageResult<OrderDto> orders;
    private Result<String> status;
    private String title;
}
