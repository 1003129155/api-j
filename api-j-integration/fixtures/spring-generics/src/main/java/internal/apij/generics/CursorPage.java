package internal.apij.generics;

/**
 * A generic subclass that forwards its own type variable to a generic
 * superclass. Specialising `CursorPage<OrderDto>` has to carry `R` through the
 * `extends` clause into `PageBase<R>`.
 *
 * @param <R> row type
 */
public class CursorPage<R> extends PageBase<R> {
    private String cursor;
}
