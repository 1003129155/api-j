package internal.apij.generics;

/**
 * A wrapper whose simple name collides with the analyzer's hardcoded table but
 * whose declared shape is deliberately different: no `code`, no `message`, no
 * `data`. Anything that guesses the layout from the class name gets every
 * single property wrong here.
 *
 * @param <T> payload type
 */
public class Result<T> {
    private boolean success;
    private String errorCode;
    private T payload;

    public boolean isSuccess() {
        return success;
    }

    public String getErrorCode() {
        return errorCode;
    }

    public T getPayload() {
        return payload;
    }
}
