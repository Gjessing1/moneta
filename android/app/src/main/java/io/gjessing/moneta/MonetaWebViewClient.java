package io.gjessing.moneta;

import android.net.Uri;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

final class MonetaWebViewClient extends BridgeWebViewClient {
    private final MainActivity activity;
    private final CaptureInbox captureInbox;
    private final Uri server;

    MonetaWebViewClient(Bridge bridge, MainActivity activity, CaptureInbox captureInbox, String serverUrl) {
        super(bridge);
        this.activity = activity;
        this.captureInbox = captureInbox;
        server = Uri.parse(serverUrl);
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        String path = url.getPath();
        if (!request.isForMainFrame() && "GET".equals(request.getMethod()) && path != null &&
            path.startsWith(CaptureInbox.WEB_PATH) && MonetaNavigation.sameOrigin(url, server)) {
            return captureInbox.openFile(path);
        }
        return super.shouldInterceptRequest(view, request);
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        super.onReceivedError(view, request, error);
        if (request.isForMainFrame()) activity.showConnectionError();
    }
}
