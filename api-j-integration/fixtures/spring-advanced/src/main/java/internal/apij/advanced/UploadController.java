package internal.apij.advanced;

import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/**
 * 文件上传与可选请求体覆盖测试
 */
@RestController
@RequestMapping("/api/advanced/files")
public class UploadController {

    /**
     * 上传文件与元数据
     */
    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public String upload(@RequestPart("file") MultipartFile file, @RequestPart("meta") ReportDto meta) {
        return "";
    }

    /**
     * 上传头像（未标注 @RequestPart 的文件参数）
     */
    @PostMapping("/avatar")
    public String avatar(@RequestParam("avatar") MultipartFile avatar) {
        return "";
    }

    /**
     * 可选请求体
     */
    @PostMapping("/optional-body")
    public String optionalBody(@RequestBody(required = false) ReportDto body) {
        return "";
    }
}
