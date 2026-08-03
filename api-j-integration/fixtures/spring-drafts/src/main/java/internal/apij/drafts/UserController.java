package internal.apij.drafts;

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

/**
 * 现代 REST 风格：@RestController + 短注解 + record DTO。
 */
@RestController
@RequestMapping(path = "/api/drafts/users", produces = MediaType.APPLICATION_JSON_VALUE)
public class UserController {

    /**
     * 分页查询用户列表
     */
    @GetMapping
    public List<UserDto> list(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) String keyword,
            @RequestHeader(name = "X-Tenant-Id", required = false) String tenantId) {
        return List.of();
    }

    /**
     * 根据 ID 获取用户
     */
    @GetMapping("/{id}")
    public UserDto get(@PathVariable long id) {
        return new UserDto(id, "fixture@example.test", "Fixture User", true);
    }

    /**
     * 创建用户
     */
    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    public UserDto create(@Valid @RequestBody CreateUserRequest request) {
        return new UserDto(1L, request.email(), request.displayName(), true);
    }

    /**
     * 整体替换用户
     */
    @PutMapping(path = "/{id}", consumes = MediaType.APPLICATION_JSON_VALUE)
    public UserDto replace(@PathVariable long id, @Valid @RequestBody CreateUserRequest request) {
        return new UserDto(id, request.email(), request.displayName(), true);
    }

    /**
     * 局部修改显示名（纯文本请求体）
     */
    @PatchMapping(path = "/{id}/name", consumes = MediaType.TEXT_PLAIN_VALUE)
    public UserDto rename(@PathVariable long id, @RequestBody String displayName) {
        return new UserDto(id, "fixture@example.test", displayName, true);
    }

    /**
     * 删除用户
     */
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable long id) {
    }

    public record CreateUserRequest(
            @NotBlank @Email String email,
            @NotBlank @Size(max = 80) String displayName) {
    }

    public record UserDto(long id, String email, String displayName, boolean active) {
    }
}
