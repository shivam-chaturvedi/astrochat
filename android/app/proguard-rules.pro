# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Add any project specific keep options here:
-keep class com.astrochat.kundli.** { *; }
-keep class com.astrochat.kundli.MainApplication { *; }
-keepclassmembers class com.astrochat.kundli.** {
    native <methods>;
}
-keep class com.facebook.fbreact.specs.** { *; }
-keep class com.google.android.play.core.aipacks.** { *; }
-dontwarn com.google.android.play.core.aipacks.**
-keep class com.rnllama.** { *; }
-dontwarn com.rnllama.**
