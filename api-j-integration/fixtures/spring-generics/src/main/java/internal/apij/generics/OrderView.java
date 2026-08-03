package internal.apij.generics;

/**
 * A payload declared as an interface. Jackson would serialise it from these
 * accessors, but the analyzer has no class body to read, so the reference cannot
 * be satisfied and has to be reported instead of passing silently.
 */
public interface OrderView {

    /** the order id */
    String getOrderId();

    /** whether the order is paid */
    boolean isPaid();
}
