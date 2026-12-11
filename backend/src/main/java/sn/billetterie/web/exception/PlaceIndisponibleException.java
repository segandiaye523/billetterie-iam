package sn.billetterie.web.exception;

/** Une ou plusieurs places demandées viennent d'être prises (HTTP 409). */
public class PlaceIndisponibleException extends RuntimeException {
    public PlaceIndisponibleException(String message) {
        super(message);
    }
}
