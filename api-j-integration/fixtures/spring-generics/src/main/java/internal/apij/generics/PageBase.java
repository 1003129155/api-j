package internal.apij.generics;

import java.util.List;

/**
 * A parameterised superclass. A subclass that fixes `E` must inherit `rows` with
 * the payload type resolved, not with `E` still unknown.
 *
 * @param <E> row type
 */
public class PageBase<E> {
    private List<E> rows;
    private long total;
}
