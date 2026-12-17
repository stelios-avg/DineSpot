import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "DineSpot — Book the exact table you want", template: "%s · DineSpot" },
  description:
    "Pick your table on a live floor plan, book for free, and settle the bill from your phone when the waiter sends it.",
  applicationName: "DineSpot",
  appleWebApp: { capable: true, title: "DineSpot", statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#f85030",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      {process.env.NODE_ENV === "development" && (
        // Next's dev prerender timer calls performance.measure with a negative end and the error overlay covers the page.
        <head>
          <script
            id="guard-performance-measure"
            dangerouslySetInnerHTML={{
              __html: `(function () {
                var measure = performance.measure.bind(performance);
                performance.measure = function (name, options) {
                  try {
                    return measure(name, options);
                  } catch (error) {
                    if (error instanceof TypeError && String(error.message).indexOf("negative time stamp") !== -1) return;
                    throw error;
                  }
                };
              })();`,
            }}
          />
        </head>
      )}
      <body className="flex min-h-full flex-col font-sans">{children}</body>
    </html>
  );
}
