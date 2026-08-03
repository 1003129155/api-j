package internal.apij.advanced;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;
import javax.validation.constraints.NotBlank;

/**
 * 报表数据传输对象
 */
public class ReportDto {
    private static final long serialVersionUID = 1L;

    @NotBlank
    private String title;

    private UUID reportId;

    private LocalDate reportDate;

    private LocalDateTime createdAt;

    private AdvancedStatus status;

    private byte[] payload;

    private transient String scratch;
}
