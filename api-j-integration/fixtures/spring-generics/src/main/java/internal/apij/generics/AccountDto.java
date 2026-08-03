package internal.apij.generics;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * No class-level naming strategy, so camelCase names must survive untouched.
 * Only the explicitly annotated property is renamed.
 */
public class AccountDto {

    private String accountName;

    @JsonProperty("balance_cents")
    private long balanceCents;

    /** Getter-only property on a class without a naming strategy. */
    public boolean isActive() {
        return true;
    }

    public String getAccountName() {
        return accountName;
    }
}
