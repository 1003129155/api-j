package internal.apij.pageable;

import java.math.BigDecimal;

/** 订单 */
public class OrderDto {
    /** 订单号 */
    private String orderNo;
    /** 金额 */
    private BigDecimal amount;
    /** 状态 */
    private String status;

    public String getOrderNo() {
        return orderNo;
    }

    public void setOrderNo(String orderNo) {
        this.orderNo = orderNo;
    }

    public BigDecimal getAmount() {
        return amount;
    }

    public void setAmount(BigDecimal amount) {
        this.amount = amount;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }
}
