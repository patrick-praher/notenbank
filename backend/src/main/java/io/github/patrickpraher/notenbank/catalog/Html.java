package io.github.patrickpraher.notenbank.catalog;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Just enough HTML handling for the catalogue pages. */
final class Html {

    private static final Pattern TAG = Pattern.compile("<[^>]*>");
    private static final Pattern ENTITY = Pattern.compile("&(#x?[0-9a-fA-F]+|[a-zA-Z]+);");

    private Html() {
    }

    /** Text of an HTML fragment: tags dropped, entities decoded, spaces collapsed. */
    static String text(String html) {
        String t = TAG.matcher(html).replaceAll(" ");
        Matcher m = ENTITY.matcher(t);
        StringBuilder sb = new StringBuilder();
        while (m.find()) {
            m.appendReplacement(sb, Matcher.quoteReplacement(entity(m.group(1), m.group())));
        }
        m.appendTail(sb);
        return sb.toString().replace('\u00a0', ' ').replaceAll("\\s+", " ").strip();
    }

    private static String entity(String e, String whole) {
        try {
            if (e.startsWith("#x") || e.startsWith("#X")) return new String(Character.toChars(Integer.parseInt(e.substring(2), 16)));
            if (e.startsWith("#")) return new String(Character.toChars(Integer.parseInt(e.substring(1))));
        } catch (IllegalArgumentException ex) {
            return whole;
        }
        return switch (e) {
            case "amp" -> "&";
            case "lt" -> "<";
            case "gt" -> ">";
            case "quot" -> "\"";
            case "apos" -> "'";
            case "nbsp" -> " ";
            case "ndash" -> "–";
            case "mdash" -> "—";
            default -> whole;
        };
    }
}
