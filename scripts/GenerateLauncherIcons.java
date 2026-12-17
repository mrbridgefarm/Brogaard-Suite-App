import java.awt.BasicStroke;
import java.awt.Color;
import java.awt.Font;
import java.awt.GradientPaint;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.Shape;
import java.awt.font.FontRenderContext;
import java.awt.font.GlyphVector;
import java.awt.font.TextAttribute;
import java.awt.geom.AffineTransform;
import java.awt.geom.Ellipse2D;
import java.awt.geom.PathIterator;
import java.awt.geom.Rectangle2D;
import java.awt.geom.RoundRectangle2D;
import java.awt.image.BufferedImage;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import javax.imageio.ImageIO;

/**
 * Generates crisp vector adaptive icons for both:
 *  - Brogaard Classic (31 date icons .Day01..Day31 + generic icon) aligned to standard Android squircle proportions
 *  - Minimalist White + Red ALL-CAPS Weekday + Large Thin/Semilight Black Numeral (217 icons .MinW1D01..MinW7D31, EN + DA)
 *
 * Also outputs squircle-masked preview PNGs when passed a second argument (preview directory).
 */
public class GenerateLauncherIcons {
    private static final String[] EN_WEEKDAYS = { "SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT" };
    private static final String[] DA_WEEKDAYS = { "S\u00d8N", "MAN", "TIR", "ONS", "TOR", "FRE", "L\u00d8R" };

    private static final DecimalFormat NUM_FMT;
    static {
        DecimalFormatSymbols sym = DecimalFormatSymbols.getInstance(Locale.US);
        NUM_FMT = new DecimalFormat("0.##", sym);
        NUM_FMT.setGroupingUsed(false);
    }

    private static String fmt(double v) {
        if (Math.abs(v) < 0.005) return "0";
        return NUM_FMT.format(v);
    }

    private static Shape layoutCenteredText(
        Font font,
        String text,
        double targetCenterX,
        double targetCenterY,
        double targetHeight
    ) {
        return layoutCenteredText(font, text, targetCenterX, targetCenterY, targetHeight, 0.0);
    }

    private static Shape layoutCenteredText(
        Font font,
        String text,
        double targetCenterX,
        double targetCenterY,
        double targetHeight,
        double maxWidth
    ) {
        FontRenderContext frc = new FontRenderContext(null, true, true);
        GlyphVector gv = font.createGlyphVector(frc, text);
        Shape raw = gv.getOutline();
        Rectangle2D bounds = raw.getBounds2D();
        if (bounds.getHeight() <= 0.001) return raw;

        double scale = targetHeight / bounds.getHeight();
        if (maxWidth > 0.0 && bounds.getWidth() * scale > maxWidth) {
            scale = maxWidth / bounds.getWidth();
        }
        double scaledW = bounds.getWidth() * scale;
        double scaledH = bounds.getHeight() * scale;
        double tx = targetCenterX - (bounds.getX() * scale + scaledW / 2.0);
        double ty = targetCenterY - (bounds.getY() * scale + scaledH / 2.0);

        AffineTransform at = new AffineTransform();
        at.translate(tx, ty);
        at.scale(scale, scale);
        return at.createTransformedShape(raw);
    }

    private static String shapeToSvgPath(Shape shape) {
        StringBuilder sb = new StringBuilder(1024);
        PathIterator it = shape.getPathIterator(null);
        double[] c = new double[6];
        while (!it.isDone()) {
            int seg = it.currentSegment(c);
            switch (seg) {
                case PathIterator.SEG_MOVETO:
                    sb.append('M').append(fmt(c[0])).append(',').append(fmt(c[1])).append(' ');
                    break;
                case PathIterator.SEG_LINETO:
                    sb.append('L').append(fmt(c[0])).append(',').append(fmt(c[1])).append(' ');
                    break;
                case PathIterator.SEG_QUADTO:
                    sb.append('Q')
                        .append(fmt(c[0])).append(',').append(fmt(c[1])).append(' ')
                        .append(fmt(c[2])).append(',').append(fmt(c[3])).append(' ');
                    break;
                case PathIterator.SEG_CUBICTO:
                    sb.append('C')
                        .append(fmt(c[0])).append(',').append(fmt(c[1])).append(' ')
                        .append(fmt(c[2])).append(',').append(fmt(c[3])).append(' ')
                        .append(fmt(c[4])).append(',').append(fmt(c[5])).append(' ');
                    break;
                case PathIterator.SEG_CLOSE:
                    sb.append("Z ");
                    break;
                default:
                    break;
            }
            it.next();
        }
        return sb.toString().trim();
    }

    private static boolean isEvenOdd(Shape shape) {
        return shape.getPathIterator(null).getWindingRule() == PathIterator.WIND_EVEN_ODD;
    }

    private static void writeUtf8(Path path, String content) throws IOException {
        Files.createDirectories(path.getParent());
        Files.writeString(path, content, StandardCharsets.UTF_8);
    }

    private static String buildClassicBgXml() {
        return "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n"
            + "<vector xmlns:android=\"http://schemas.android.com/apk/res/android\"\n"
            + "    xmlns:aapt=\"http://schemas.android.com/aapt\"\n"
            + "    android:width=\"108dp\"\n"
            + "    android:height=\"108dp\"\n"
            + "    android:viewportWidth=\"108\"\n"
            + "    android:viewportHeight=\"108\">\n"
            + "    <path android:pathData=\"M0,0h108v108h-108z\">\n"
            + "        <aapt:attr name=\"android:fillColor\">\n"
            + "            <gradient\n"
            + "                android:startX=\"12\"\n"
            + "                android:startY=\"12\"\n"
            + "                android:endX=\"96\"\n"
            + "                android:endY=\"96\"\n"
            + "                android:type=\"linear\">\n"
            + "                <item android:offset=\"0.0\" android:color=\"#1D4ED8\" />\n"
            + "                <item android:offset=\"0.55\" android:color=\"#2563EB\" />\n"
            + "                <item android:offset=\"1.0\" android:color=\"#4338CA\" />\n"
            + "            </gradient>\n"
            + "        </aapt:attr>\n"
            + "    </path>\n"
            + "    <path android:pathData=\"M0,0h108v35h-108z\" android:fillColor=\"#2B0F172A\" />\n"
            + "    <path android:pathData=\"M0,35h108v1.1h-108z\" android:fillColor=\"#2EFFFFFF\" />\n"
            + "</vector>\n";
    }

    private static String buildClassicFgXml(String numText, Font boldFont) {
        StringBuilder sb = new StringBuilder();
        sb.append("<?xml version=\"1.0\" encoding=\"utf-8\"?>\n")
            .append("<vector xmlns:android=\"http://schemas.android.com/apk/res/android\"\n")
            .append("    android:width=\"108dp\"\n")
            .append("    android:height=\"108dp\"\n")
            .append("    android:viewportWidth=\"108\"\n")
            .append("    android:viewportHeight=\"108\">\n")
            .append("    <!-- Calendar binder rings inside top header -->\n")
            .append("    <path\n")
            .append("        android:pathData=\"M39,24.5 L39,30.5 M69,24.5 L69,30.5\"\n")
            .append("        android:strokeColor=\"#FFFFFFFF\"\n")
            .append("        android:strokeWidth=\"3.3\"\n")
            .append("        android:strokeLineCap=\"round\" />\n");

        if (numText == null) {
            sb.append("    <path\n")
                .append("        android:pathData=\"M37,48 L71,48 M37,56 L71,56 M37,64 L59,64\"\n")
                .append("        android:strokeColor=\"#D9FFFFFF\"\n")
                .append("        android:strokeWidth=\"3.2\"\n")
                .append("        android:strokeLineCap=\"round\" />\n");
        } else {
            Shape numShape = layoutCenteredText(boldFont, numText, 54.0, 54.5, 25.5);
            String pathData = shapeToSvgPath(numShape);
            sb.append("    <path\n")
                .append("        android:pathData=\"").append(pathData).append("\"\n");
            if (isEvenOdd(numShape)) {
                sb.append("        android:fillType=\"evenOdd\"\n");
            }
            sb.append("        android:fillColor=\"#FFFFFFFF\" />\n");
        }

        sb.append("    <!-- Brogaard Suite dots -->\n")
            .append("    <path android:pathData=\"M44,75.8 A2.3,2.3 0 1,1 43.99,75.8 Z\" android:fillColor=\"#60A5FA\" />\n")
            .append("    <path android:pathData=\"M54,75.8 A2.3,2.3 0 1,1 53.99,75.8 Z\" android:fillColor=\"#34D399\" />\n")
            .append("    <path android:pathData=\"M64,75.8 A2.3,2.3 0 1,1 63.99,75.8 Z\" android:fillColor=\"#F472B6\" />\n")
            .append("</vector>\n");
        return sb.toString();
    }

    private static String buildMinimalBgXml() {
        return "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n"
            + "<vector xmlns:android=\"http://schemas.android.com/apk/res/android\"\n"
            + "    android:width=\"108dp\"\n"
            + "    android:height=\"108dp\"\n"
            + "    android:viewportWidth=\"108\"\n"
            + "    android:viewportHeight=\"108\">\n"
            + "    <path android:pathData=\"M0,0h108v108h-108z\" android:fillColor=\"#FFFFFFFF\" />\n"
            + "</vector>\n";
    }

    private static String buildSingleVectorPathXml(Shape shape, String fillColor) {
        StringBuilder sb = new StringBuilder();
        sb.append("<?xml version=\"1.0\" encoding=\"utf-8\"?>\n")
            .append("<vector xmlns:android=\"http://schemas.android.com/apk/res/android\"\n")
            .append("    android:width=\"108dp\"\n")
            .append("    android:height=\"108dp\"\n")
            .append("    android:viewportWidth=\"108\"\n")
            .append("    android:viewportHeight=\"108\">\n")
            .append("    <path\n")
            .append("        android:pathData=\"").append(shapeToSvgPath(shape)).append("\"\n");
        if (isEvenOdd(shape)) {
            sb.append("        android:fillType=\"evenOdd\"\n");
        }
        sb.append("        android:fillColor=\"").append(fillColor).append("\" />\n")
            .append("</vector>\n");
        return sb.toString();
    }

    private static String buildWidgetClassicBgXml() {
        return "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n"
            + "<vector xmlns:android=\"http://schemas.android.com/apk/res/android\"\n"
            + "    xmlns:aapt=\"http://schemas.android.com/aapt\"\n"
            + "    android:width=\"64dp\"\n"
            + "    android:height=\"64dp\"\n"
            + "    android:viewportWidth=\"64\"\n"
            + "    android:viewportHeight=\"64\">\n"
            + "    <path android:pathData=\"M16,2 L48,2 A14,14 0 0,1 62,16 L62,48 A14,14 0 0,1 48,62 L16,62 A14,14 0 0,1 2,48 L2,16 A14,14 0 0,1 16,2 Z\">\n"
            + "        <aapt:attr name=\"android:fillColor\">\n"
            + "            <gradient\n"
            + "                android:startX=\"6\"\n"
            + "                android:startY=\"6\"\n"
            + "                android:endX=\"58\"\n"
            + "                android:endY=\"58\"\n"
            + "                android:type=\"linear\">\n"
            + "                <item android:offset=\"0.0\" android:color=\"#1D4ED8\" />\n"
            + "                <item android:offset=\"0.55\" android:color=\"#2563EB\" />\n"
            + "                <item android:offset=\"1.0\" android:color=\"#4338CA\" />\n"
            + "            </gradient>\n"
            + "        </aapt:attr>\n"
            + "    </path>\n"
            + "    <path android:pathData=\"M16,2 L48,2 A14,14 0 0,1 62,16 L62,18 L2,18 L2,16 A14,14 0 0,1 16,2 Z\" android:fillColor=\"#2B0F172A\" />\n"
            + "    <path android:pathData=\"M20,10.5 L20,15.5 M44,10.5 L44,15.5\" android:strokeColor=\"#FFFFFFFF\" android:strokeWidth=\"2.5\" android:strokeLineCap=\"round\" />\n"
            + "    <path android:pathData=\"M23,51 A2.0,2.0 0 1,1 22.99,51 Z\" android:fillColor=\"#60A5FA\" />\n"
            + "    <path android:pathData=\"M32,51 A2.0,2.0 0 1,1 31.99,51 Z\" android:fillColor=\"#34D399\" />\n"
            + "    <path android:pathData=\"M41,51 A2.0,2.0 0 1,1 40.99,51 Z\" android:fillColor=\"#F472B6\" />\n"
            + "</vector>\n";
    }

    private static String buildWidgetMinimalBgXml() {
        return "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n"
            + "<vector xmlns:android=\"http://schemas.android.com/apk/res/android\"\n"
            + "    android:width=\"64dp\"\n"
            + "    android:height=\"64dp\"\n"
            + "    android:viewportWidth=\"64\"\n"
            + "    android:viewportHeight=\"64\">\n"
            + "    <path\n"
            + "        android:pathData=\"M16,2 L48,2 A14,14 0 0,1 62,16 L62,48 A14,14 0 0,1 48,62 L16,62 A14,14 0 0,1 2,48 L2,16 A14,14 0 0,1 16,2 Z\"\n"
            + "        android:fillColor=\"#FFFFFFFF\"\n"
            + "        android:strokeColor=\"#140F172A\"\n"
            + "        android:strokeWidth=\"1.0\" />\n"
            + "</vector>\n";
    }

    private static String pad2(int d) {
        return d < 10 ? "0" + d : String.valueOf(d);
    }

    private static void renderPreviewPng(
        File outFile,
        boolean minimal,
        String weekdayText,
        String numText,
        Font boldFont,
        Font minWdFont,
        Font minNumFont
    ) throws IOException {
        int size = 432;
        double scale = size / 108.0;
        BufferedImage img = new BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = img.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);

        // Simulated phone dark background + Android squircle clip
        g.setColor(new Color(0x0B0E17));
        g.fillRect(0, 0, size, size);

        double inset = 18.0 * scale;
        double tileSize = 72.0 * scale;
        double arc = 24.0 * scale;
        Shape squircle = new RoundRectangle2D.Double(inset, inset, tileSize, tileSize, arc, arc);
        g.setClip(squircle);

        if (minimal) {
            g.setColor(Color.WHITE);
            g.fill(squircle);

            Shape wdShape = layoutCenteredText(minWdFont, weekdayText, 54.0, 31.8, 9.8, 42.0);
            Shape numShape = layoutCenteredText(minNumFont, numText, 54.0, 60.5, 34.0, 50.0);
            AffineTransform sAt = AffineTransform.getScaleInstance(scale, scale);

            g.setColor(new Color(0xFF3B30));
            g.fill(sAt.createTransformedShape(wdShape));
            g.setColor(Color.BLACK);
            g.fill(sAt.createTransformedShape(numShape));
        } else {
            GradientPaint gp = new GradientPaint(
                (float) (12 * scale), (float) (12 * scale), new Color(0x1D4ED8),
                (float) (96 * scale), (float) (96 * scale), new Color(0x4338CA)
            );
            g.setPaint(gp);
            g.fillRect(0, 0, size, size);
            g.setColor(new Color(15, 23, 42, 43));
            g.fill(new Rectangle2D.Double(0, 0, size, 35.0 * scale));
            g.setColor(new Color(255, 255, 255, 46));
            g.fill(new Rectangle2D.Double(0, 35.0 * scale, size, 1.1 * scale));

            g.setColor(Color.WHITE);
            g.setStroke(new BasicStroke((float) (3.3 * scale), BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
            g.drawLine((int) (39 * scale), (int) (24.5 * scale), (int) (39 * scale), (int) (30.5 * scale));
            g.drawLine((int) (69 * scale), (int) (24.5 * scale), (int) (69 * scale), (int) (30.5 * scale));

            AffineTransform sAt = AffineTransform.getScaleInstance(scale, scale);
            Shape numShape = layoutCenteredText(boldFont, numText, 54.0, 54.5, 25.5);
            g.fill(sAt.createTransformedShape(numShape));

            double r = 2.3 * scale;
            g.setColor(new Color(0x60A5FA));
            g.fill(new Ellipse2D.Double(44 * scale - r, 75.8 * scale - r, r * 2, r * 2));
            g.setColor(new Color(0x34D399));
            g.fill(new Ellipse2D.Double(54 * scale - r, 75.8 * scale - r, r * 2, r * 2));
            g.setColor(new Color(0xF472B6));
            g.fill(new Ellipse2D.Double(64 * scale - r, 75.8 * scale - r, r * 2, r * 2));
        }

        g.dispose();
        outFile.getParentFile().mkdirs();
        ImageIO.write(img, "png", outFile);
    }

    public static void main(String[] args) throws Exception {
        if (args.length < 1) {
            throw new IllegalArgumentException("Usage: GenerateLauncherIcons <android-res-dir> [preview-dir] [manifest-path]");
        }
        Path resDir = Path.of(args[0]);
        Path previewDir = args.length >= 2 && !args[1].isEmpty() ? Path.of(args[1]) : null;
        Path manifestPath = args.length >= 3 && !args[2].isEmpty() ? Path.of(args[2]) : null;

        Font classicBoldFont = new Font("Segoe UI", Font.BOLD, 120);

        Map<TextAttribute, Object> wdAttrs = new HashMap<>();
        wdAttrs.put(TextAttribute.FAMILY, "Segoe UI");
        wdAttrs.put(TextAttribute.WEIGHT, TextAttribute.WEIGHT_BOLD);
        wdAttrs.put(TextAttribute.SIZE, 100);
        wdAttrs.put(TextAttribute.TRACKING, 0.06f);
        Font minimalWdFont = new Font(wdAttrs);

        Font minimalNumFont = new Font("Segoe UI Semilight", Font.PLAIN, 140);
        if (minimalNumFont.getFamily().equalsIgnoreCase("Dialog")) {
            minimalNumFont = new Font("Segoe UI Light", Font.PLAIN, 140);
        }
        if (minimalNumFont.getFamily().equalsIgnoreCase("Dialog")) {
            minimalNumFont = new Font("Segoe UI", Font.PLAIN, 140);
        }

        // 1. Classic icon resources
        writeUtf8(resDir.resolve("drawable/ic_launcher_bg.xml"), buildClassicBgXml());
        writeUtf8(resDir.resolve("drawable/ic_launcher_fg_generic.xml"), buildClassicFgXml(null, classicBoldFont));
        for (int d = 1; d <= 31; d++) {
            String dd = pad2(d);
            writeUtf8(
                resDir.resolve("drawable/ic_launcher_fg_" + dd + ".xml"),
                buildClassicFgXml(String.valueOf(d), classicBoldFont)
            );
        }

        // 2. Minimalist icon resources
        writeUtf8(resDir.resolve("drawable/ic_launcher_minimal_bg.xml"), buildMinimalBgXml());

        for (int w = 1; w <= 7; w++) {
            String enWd = EN_WEEKDAYS[w - 1];
            String daWd = DA_WEEKDAYS[w - 1];
            Shape enShape = layoutCenteredText(minimalWdFont, enWd, 54.0, 31.8, 9.8, 42.0);
            Shape daShape = layoutCenteredText(minimalWdFont, daWd, 54.0, 31.8, 9.8, 42.0);
            writeUtf8(
                resDir.resolve("drawable/ic_min_wd_" + w + ".xml"),
                buildSingleVectorPathXml(enShape, "#FF3B30")
            );
            writeUtf8(
                resDir.resolve("drawable-da/ic_min_wd_" + w + ".xml"),
                buildSingleVectorPathXml(daShape, "#FF3B30")
            );
        }

        for (int d = 1; d <= 31; d++) {
            String dd = pad2(d);
            Shape numShape = layoutCenteredText(minimalNumFont, String.valueOf(d), 54.0, 60.5, 34.0, 50.0);
            writeUtf8(
                resDir.resolve("drawable/ic_min_num_" + dd + ".xml"),
                buildSingleVectorPathXml(numShape, "#000000")
            );
        }

        for (int w = 1; w <= 7; w++) {
            for (int d = 1; d <= 31; d++) {
                String dd = pad2(d);
                String fgName = "ic_min_fg_w" + w + "_d" + dd;
                String layerList = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n"
                    + "<layer-list xmlns:android=\"http://schemas.android.com/apk/res/android\">\n"
                    + "    <item android:drawable=\"@drawable/ic_min_wd_" + w + "\" />\n"
                    + "    <item android:drawable=\"@drawable/ic_min_num_" + dd + "\" />\n"
                    + "</layer-list>\n";
                writeUtf8(resDir.resolve("drawable/" + fgName + ".xml"), layerList);

                String mipmap = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n"
                    + "<adaptive-icon xmlns:android=\"http://schemas.android.com/apk/res/android\">\n"
                    + "    <background android:drawable=\"@drawable/ic_launcher_minimal_bg\" />\n"
                    + "    <foreground android:drawable=\"@drawable/" + fgName + "\" />\n"
                    + "    <monochrome android:drawable=\"@drawable/" + fgName + "\" />\n"
                    + "</adaptive-icon>\n";
                writeUtf8(
                    resDir.resolve("mipmap-anydpi-v26/ic_launcher_min_w" + w + "_d" + dd + ".xml"),
                    mipmap
                );
            }
        }

        // 3. 1x1 DateIconWidget tiles (classic & minimal)
        writeUtf8(resDir.resolve("drawable/widget_date_icon_bg.xml"), buildWidgetClassicBgXml());
        writeUtf8(resDir.resolve("drawable/widget_date_icon_minimal_bg.xml"), buildWidgetMinimalBgXml());

        // 4. Update AndroidManifest.xml dynamic activity-aliases cleanly
        if (manifestPath != null && Files.exists(manifestPath)) {
            String manifest = Files.readString(manifestPath, StandardCharsets.UTF_8);
            StringBuilder aliases = new StringBuilder();
            aliases.append("        <!-- BEGIN_DYNAMIC_ICON_ALIASES -->\n");
            for (int d = 1; d <= 31; d++) {
                String dd = pad2(d);
                aliases.append("        <activity-alias\n")
                    .append("            android:name=\".Day").append(dd).append("\"\n")
                    .append("            android:targetActivity=\".MainActivity\"\n")
                    .append("            android:enabled=\"").append(d == 1 ? "true" : "false").append("\"\n")
                    .append("            android:exported=\"true\"\n")
                    .append("            android:icon=\"@mipmap/ic_launcher_day_").append(dd).append("\"\n")
                    .append("            android:roundIcon=\"@mipmap/ic_launcher_day_").append(dd).append("\"\n")
                    .append("            android:label=\"@string/app_name\">\n")
                    .append("            <intent-filter>\n")
                    .append("                <action android:name=\"android.intent.action.MAIN\" />\n")
                    .append("                <category android:name=\"android.intent.category.LAUNCHER\" />\n")
                    .append("            </intent-filter>\n")
                    .append("        </activity-alias>\n");
            }
            for (int w = 1; w <= 7; w++) {
                for (int d = 1; d <= 31; d++) {
                    String dd = pad2(d);
                    aliases.append("        <activity-alias\n")
                        .append("            android:name=\".MinW").append(w).append("D").append(dd).append("\"\n")
                        .append("            android:targetActivity=\".MainActivity\"\n")
                        .append("            android:enabled=\"false\"\n")
                        .append("            android:exported=\"true\"\n")
                        .append("            android:icon=\"@mipmap/ic_launcher_min_w").append(w).append("_d").append(dd).append("\"\n")
                        .append("            android:roundIcon=\"@mipmap/ic_launcher_min_w").append(w).append("_d").append(dd).append("\"\n")
                        .append("            android:label=\"@string/app_name\">\n")
                        .append("            <intent-filter>\n")
                        .append("                <action android:name=\"android.intent.action.MAIN\" />\n")
                        .append("                <category android:name=\"android.intent.category.LAUNCHER\" />\n")
                        .append("            </intent-filter>\n")
                        .append("        </activity-alias>\n");
                }
            }
            aliases.append("        <!-- END_DYNAMIC_ICON_ALIASES -->");

            String updated;
            int beginMarker = manifest.indexOf("        <!-- BEGIN_DYNAMIC_ICON_ALIASES -->");
            int endMarker = manifest.indexOf("        <!-- END_DYNAMIC_ICON_ALIASES -->");
            if (beginMarker >= 0 && endMarker > beginMarker) {
                int endLineEnd = endMarker + "        <!-- END_DYNAMIC_ICON_ALIASES -->".length();
                updated = manifest.substring(0, beginMarker) + aliases + manifest.substring(endLineEnd);
            } else {
                int firstAlias = manifest.indexOf("        <activity-alias");
                int lastAliasEnd = manifest.lastIndexOf("</activity-alias>");
                if (firstAlias < 0 || lastAliasEnd < firstAlias) {
                    throw new IllegalStateException("Could not find <activity-alias> block in AndroidManifest.xml");
                }
                int closeEnd = lastAliasEnd + "</activity-alias>".length();
                updated = manifest.substring(0, firstAlias) + aliases + manifest.substring(closeEnd);
            }
            writeUtf8(manifestPath, updated);
        }

        // 5. Optional squircle preview PNGs
        if (previewDir != null) {
            renderPreviewPng(
                previewDir.resolve("preview_classic_16.png").toFile(),
                false, null, "16", classicBoldFont, minimalWdFont, minimalNumFont
            );
            renderPreviewPng(
                previewDir.resolve("preview_minimal_sat_20.png").toFile(),
                true, "SAT", "20", classicBoldFont, minimalWdFont, minimalNumFont
            );
            renderPreviewPng(
                previewDir.resolve("preview_minimal_lor_16.png").toFile(),
                true, "L\u00d8R", "16", classicBoldFont, minimalWdFont, minimalNumFont
            );
        }

        System.out.println("Generated classic (31) + minimal (217) adaptive icons and updated AndroidManifest.xml cleanly.");
    }
}
