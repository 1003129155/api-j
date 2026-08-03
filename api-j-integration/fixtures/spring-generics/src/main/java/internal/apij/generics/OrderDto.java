package internal.apij.generics;

import com.fasterxml.jackson.annotation.JsonFormat;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.PropertyNamingStrategies;
import com.fasterxml.jackson.databind.annotation.JsonNaming;
import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * Every property here goes on the wire under a different name than the Java
 * field, or does not go on the wire at all.
 */
@JsonNaming(PropertyNamingStrategies.SnakeCaseStrategy.class)
public class OrderDto {

    /** An explicit wire name beats the class naming strategy. */
    @JsonProperty("order_no")
    private String orderId;

    /** Renamed by the naming strategy alone. */
    private String customerName;

    /** Never serialised. */
    @JsonIgnore
    private String internalToken;

    /** Required on the wire, and renamed by the strategy. */
    @JsonProperty(required = true)
    private BigDecimal totalAmount;

    /** A pattern narrows the string format. */
    @JsonFormat(pattern = "yyyy-MM-dd HH:mm:ss")
    private LocalDateTime createdAt;

    /** A long deliberately serialised as a string to survive JavaScript. */
    @JsonFormat(shape = JsonFormat.Shape.STRING)
    private Long version;

    /** Hidden by an annotation on the accessor rather than on the field. */
    private String password;

    private static final long serialVersionUID = 1L;
    private transient String scratch;

    public String getOrderId() {
        return orderId;
    }

    public String getCustomerName() {
        return customerName;
    }

    /** Derived: there is no backing field for this one. */
    public String getDisplayLabel() {
        return customerName + " / " + orderId;
    }

    /** An is-getter contributes a boolean property. */
    public boolean isVip() {
        return true;
    }

    @JsonIgnore
    public String getPassword() {
        return password;
    }

    @JsonIgnore
    public String getSecretHint() {
        return "no";
    }

    /** Not a property: it takes an argument. */
    public String getFormatted(String locale) {
        return locale;
    }

    /** Not a property: getters do not return void. */
    public void getNothing() {
    }
}
