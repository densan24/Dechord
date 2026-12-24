package in.dechord.app;

/** Why Google Play services refused, in the words the page knows (app/src/account/google.ts). */
final class GoogleProblem {

    static final String CANCELED = "CANCELED";
    static final String NOT_REGISTERED = "NOT_REGISTERED";
    static final String OFFLINE = "OFFLINE";
    static final String NO_PLAY_SERVICES = "NO_PLAY_SERVICES";
    static final String SIGN_IN_NEEDED = "SIGN_IN_NEEDED";
    static final String YOUTUBE_REFUSED = "YOUTUBE_REFUSED";
    static final String FAILED = "FAILED";

    private GoogleProblem() {}

    /**
     * [status] is one of CommonStatusCodes. A build Google doesn't know (its
     * package and signing certificate match no OAuth client) is a developer
     * error, or an internal one that says so only in its message.
     */
    static String of(int status, String message) {
        if (message != null && message.contains("UNREGISTERED_ON_API_CONSOLE")) return NOT_REGISTERED;
        switch (status) {
            case 10: // DEVELOPER_ERROR
                return NOT_REGISTERED;
            case 16: // CANCELED
                return CANCELED;
            case 7: // NETWORK_ERROR
            case 15: // TIMEOUT
                return OFFLINE;
            case 4: // SIGN_IN_REQUIRED
            case 5: // INVALID_ACCOUNT
            case 6: // RESOLUTION_REQUIRED
                return SIGN_IN_NEEDED;
            case 1: // ConnectionResult.SERVICE_MISSING
            case 2: // SERVICE_VERSION_UPDATE_REQUIRED
            case 3: // SERVICE_DISABLED
            case 9: // SERVICE_INVALID
            case 17: // API_NOT_CONNECTED
                return NO_PLAY_SERVICES;
            default:
                return FAILED;
        }
    }
}
