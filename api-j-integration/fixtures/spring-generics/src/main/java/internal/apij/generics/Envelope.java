package internal.apij.generics;

/**
 * A generic type whose own type variable is forwarded into another generic
 * type. Specialising `Envelope<OrderDto>` has to carry `P` through into
 * `Result<P>` to get `nested` right.
 *
 * @param <P> body type
 */
public class Envelope<P> {
    private String requestId;
    private P body;
    private Result<P> nested;
}
