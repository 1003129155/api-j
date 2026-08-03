package internal.apij.generics;

/**
 * A concrete subclass that pins its superclass's type argument. The payload type
 * lives only in the `extends` clause, nowhere else in this file.
 */
public class OrderPage extends PageBase<OrderDto> {
    private String generatedAt;
}
