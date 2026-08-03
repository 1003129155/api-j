package internal.apij.advanced;

import org.springframework.web.bind.annotation.RestController;

/**
 * 实现类不重复声明任何映射注解
 */
@RestController
public class OrderApiController implements OrderApi {

    @Override
    public ReportDto getOrder(Long id) {
        return new ReportDto();
    }

    @Override
    public ReportDto createOrder(ReportDto request) {
        return request;
    }
}
