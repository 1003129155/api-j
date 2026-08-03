package internal.apij.fixture.api;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping(path = "/api/users", produces = MediaType.APPLICATION_JSON_VALUE)
public class UserController {
    @GetMapping
    public List<UserResponse> list(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestHeader(name = "X-Tenant-Id", required = false) String tenantId) {
        return List.of(new UserResponse(1L, "fixture@example.test", "Fixture User"));
    }

    @GetMapping("/{id}")
    public UserResponse get(@PathVariable long id) {
        return new UserResponse(id, "fixture@example.test", "Fixture User");
    }

    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    public UserResponse create(@Valid @RequestBody CreateUserRequest request) {
        return new UserResponse(1L, request.email(), request.displayName());
    }

    @PutMapping(path = "/{id}", consumes = MediaType.APPLICATION_JSON_VALUE)
    public UserResponse replace(@PathVariable long id, @Valid @RequestBody CreateUserRequest request) {
        return new UserResponse(id, request.email(), request.displayName());
    }

    @PatchMapping(path = "/{id}/display-name", consumes = MediaType.TEXT_PLAIN_VALUE)
    public UserResponse rename(@PathVariable long id, @RequestBody String displayName) {
        return new UserResponse(id, "fixture@example.test", displayName);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable long id) {
    }

    public record CreateUserRequest(
            @NotBlank @Email String email,
            @NotBlank @Size(max = 80) String displayName) {
    }

    public record UserResponse(long id, String email, String displayName) {
    }
}
