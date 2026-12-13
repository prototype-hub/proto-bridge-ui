<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { init, use, type ComposeOption, type EChartsType } from 'echarts/core'
import { LineChart, type LineSeriesOption } from 'echarts/charts'
import {
  GridComponent,
  TooltipComponent,
  type GridComponentOption,
  type TooltipComponentOption,
} from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'

use([LineChart, GridComponent, TooltipComponent, SVGRenderer])
type TrendOption = ComposeOption<LineSeriesOption | GridComponentOption | TooltipComponentOption>
const props = defineProps<{
  points: { date: string; visits: number | null }[]
  dateLabel: (date: string) => string
  numberLabel: (value: number) => string
}>()
const { t, locale } = useI18n()
const hasVisits = computed(() => props.points.some((point) => (point.visits || 0) > 0))
const hasCollected = computed(() => props.points.some((point) => point.visits !== null))
const plot = ref<HTMLDivElement>()
let chart: EChartsType | undefined
let observer: ResizeObserver | undefined

function render() {
  if (!chart || !plot.value) return
  const style = getComputedStyle(plot.value)
  const token = (name: string) => style.getPropertyValue(name).trim()
  chart.setOption<TrendOption>(
    {
      animation: false,
      textStyle: { fontFamily: style.fontFamily },
      grid: {
        top: 20,
        right: 12,
        bottom: 12,
        left: 8,
        outerBoundsMode: 'same',
        containLabel: true,
      },
      tooltip: {
        trigger: 'axis',
        renderMode: 'richText',
        confine: true,
        axisPointer: { type: 'line', snap: true },
        backgroundColor: token('--color-surface'),
        borderColor: token('--color-border'),
        textStyle: { color: token('--color-text') },
        formatter(params) {
          const datum = Array.isArray(params) ? params[0] : params
          const point = props.points[datum?.dataIndex ?? -1]
          if (!point) return ''
          return `${props.dateLabel(point.date)}\n${t('proto.statisticsVisits')}: ${
            point.visits === null
              ? t('proto.statisticsNotCollected')
              : props.numberLabel(point.visits)
          }`
        },
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: props.points.map((point) => point.date),
        axisLine: { lineStyle: { color: token('--color-border') } },
        axisTick: { show: false },
        axisLabel: {
          color: token('--color-muted'),
          formatter: props.dateLabel,
          hideOverlap: true,
          margin: 16,
        },
      },
      yAxis: {
        type: 'value',
        min: 0,
        minInterval: 1,
        splitNumber: 3,
        axisLabel: { color: token('--color-muted'), formatter: props.numberLabel },
        splitLine: { lineStyle: { color: token('--color-border'), type: 'dashed' } },
      },
      series: [
        {
          type: 'line',
          name: t('proto.statisticsVisits'),
          data: props.points.map((point) => point.visits),
          connectNulls: false,
          symbolSize: 7,
          lineStyle: { width: 2.5 },
          itemStyle: { color: token('--color-primary') },
          emphasis: { scale: 1.5 },
        },
      ],
    },
    { notMerge: true },
  )
}
watch(
  plot,
  (element) => {
    observer?.disconnect()
    chart?.dispose()
    chart = undefined
    if (!element) return
    chart = init(element, undefined, { renderer: 'svg' })
    observer = new ResizeObserver(() => chart?.resize())
    observer.observe(element)
    render()
  },
  { flush: 'post' },
)
watch([() => props.points, locale, () => props.dateLabel, () => props.numberLabel], render, {
  deep: true,
  flush: 'post',
})
onBeforeUnmount(() => {
  observer?.disconnect()
  chart?.dispose()
})
</script>
<template>
  <figure class="visit-trend">
    <div
      v-if="hasVisits"
      ref="plot"
      class="trend-plot"
      role="img"
      :aria-label="t('proto.statisticsTrend')"
    />
    <p v-else class="trend-empty">
      {{ t(hasCollected ? 'proto.statisticsZeroVisits' : 'proto.statisticsUncollected') }}
    </p>
    <figcaption>
      <details>
        <summary>{{ t('proto.statisticsDailyValues') }}</summary>
        <div class="trend-table-scroll" tabindex="0" :aria-label="t('proto.statisticsDailyValues')">
          <table>
            <thead>
              <tr>
                <th scope="col">{{ t('proto.statisticsDate') }}</th>
                <th scope="col">{{ t('proto.statisticsVisits') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="point in points" :key="point.date">
                <th scope="row">{{ dateLabel(point.date) }}</th>
                <td>
                  {{
                    point.visits === null
                      ? t('proto.statisticsNotCollected')
                      : numberLabel(point.visits)
                  }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </figcaption>
  </figure>
</template>
<style scoped>
.visit-trend {
  margin: 0;
  min-width: 0;
}
.trend-plot {
  width: 100%;
  height: 240px;
  min-width: 0;
}
.trend-empty {
  min-height: 180px;
  display: grid;
  place-items: center;
  margin: 0;
  color: var(--color-muted);
  text-align: center;
}
summary {
  width: fit-content;
  cursor: pointer;
  color: var(--color-primary);
  padding: var(--space-2) 0;
}
.trend-table-scroll {
  max-height: 260px;
  overflow: auto;
  margin-top: var(--space-2);
}
table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
th,
td {
  padding: var(--space-2);
  border-bottom: 1px solid var(--color-border);
  text-align: left;
}
th {
  font-weight: 500;
}
td,
th:last-child {
  text-align: right;
}
</style>
