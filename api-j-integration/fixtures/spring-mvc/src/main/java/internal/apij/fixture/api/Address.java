package internal.apij.fixture.api;

import jakarta.validation.constraints.NotBlank;

public class Address {
    @NotBlank
    private String city;
}
