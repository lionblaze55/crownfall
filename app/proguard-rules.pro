# The page calls these methods by name, so they have to keep them.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
