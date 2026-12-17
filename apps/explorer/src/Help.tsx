import { Image, StyleSheet, Text, View } from 'react-native';
import homeV1 from '../assets/guide/v0.1-home.webp';
import chartV1 from '../assets/guide/v0.1-chart.webp';
import homeV2 from '../assets/guide/v0.2-home.webp';
import datasetV2 from '../assets/guide/v0.2-dataset.webp';
import chartV2 from '../assets/guide/v0.2-live-chart.webp';
import compareV2 from '../assets/guide/v0.2-compare.webp';
import { colours as c } from './tokens';

// Keep this user-facing summary and its screenshots in sync with README.md and docs/user-guide.md.
const sections = [
  {
    title: 'v0.1: Find a reviewed statistic',
    text: 'Search the curated catalogue or sort by name or data period. Open a statistic to see its source and returned coverage.',
    image: homeV1,
    alt: 'v0.1 Discover page showing a search box and a list of reviewed statistics',
  },
  {
    title: 'v0.1: Read a chart',
    text: 'Choose a time range, inspect points on the chart or open the data table. On the web you can download a CSV or share a chart link.',
    image: chartV1,
    alt: 'v0.1 Balance on goods chart with time-range and chart-view controls',
  },
  {
    title: 'v0.2: Browse or search',
    text: 'Start with an ABS topic or select All datasets. In web search, Matching series opens a dataset with a matching filter already selected.',
    image: homeV2,
    alt: 'v0.2 Discover page with dataset search and topic tiles',
  },
  {
    title: 'v0.2: Choose your data',
    text: 'Select a reviewed series to open its saved snapshot, or use Explore dataset and choose filters such as measure, region and frequency. Use Dataset version to switch between boundary years where offered.',
    image: datasetV2,
    alt: 'Consumer Price Index dataset showing a reviewed series and live filters for measure, index and region',
  },
  {
    title: 'v0.2: Inspect live observations',
    text: 'Live series can be monthly, quarterly or annual. They are not reviewed by this project: check the linked ABS source before relying on the figures. Use the chart controls or data table to inspect observations and download a CSV on the web.',
    image: chartV2,
    alt: 'Live food and non-alcoholic beverages CPI chart with point inspection controls',
  },
  {
    title: 'v0.2: Compare and export',
    text: 'Use Add to comparison, then change the filters and add another series. Compare up to five series in the same dataset with the same frequency and unit. Open Show breakdown table to see their values side by side. On the web, download the comparison CSV or share the page address.',
    image: compareV2,
    alt: 'Comparison of two CPI series with a numbered legend and breakdown table controls',
  },
];

export function Help() {
  return (
    <View style={styles.guide}>
      <Text accessibilityRole="header" style={styles.title}>
        Help and user guide
      </Text>
      <Text style={styles.body}>
        Browse, chart and compare Australian Bureau of Statistics (ABS) time series. This is an
        independent project, not affiliated with or endorsed by the ABS. It combines saved, reviewed
        snapshots with live data from the ABS Data API and does not cover every ABS statistic.
      </Text>
      {sections.map(({ title, text, image, alt }) => (
        <View key={title} style={styles.section}>
          <Text accessibilityRole="header" style={styles.heading}>
            {title}
          </Text>
          <Text style={styles.body}>{text}</Text>
          <Image
            accessible
            accessibilityLabel={alt}
            source={image}
            resizeMode="contain"
            style={styles.screenshot}
          />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  guide: { maxWidth: 960, gap: 20 },
  title: { color: c.ink, fontSize: 32, fontWeight: '700' },
  heading: { color: c.ink, fontSize: 22, fontWeight: '700' },
  body: { color: c.muted, fontSize: 16, lineHeight: 24 },
  section: { gap: 10 },
  screenshot: { width: '100%', aspectRatio: 1.6 },
});
