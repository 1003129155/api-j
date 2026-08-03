package internal.apij.generics;

import java.util.List;

/**
 * A wrapper the hardcoded table has never heard of, using a type variable name
 * other than `T` and holding its payload in a `List<E>` rather than a bare `E`.
 *
 * @param <E> row type
 */
public class PageResult<E> {
    private int code;
    private String message;
    private List<E> rows;
    private long total;
    private int page;
    private int size;
}
