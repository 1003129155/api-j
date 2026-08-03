package internal.apij.fixture.api;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import java.util.Map;

public class UserEnvelope {
    @NotNull
    private Address primaryAddress;

    @NotEmpty
    private List<Address> addresses;

    @NotNull
    private Map<String, String> metadata;
}
