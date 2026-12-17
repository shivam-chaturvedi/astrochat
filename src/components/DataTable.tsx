import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { GlassCard } from './GlassCard';

export interface TableColumn {
  label: string;
  flex?: number;
  align?: 'left' | 'right';
}

interface DataTableProps {
  columns: TableColumn[];
  rows: Array<Array<React.ReactNode>>;
}

export const DataTable = React.memo(function DataTable({
  columns,
  rows,
}: DataTableProps) {
  const { colors } = useTheme();

  return (
    <GlassCard>
      <View style={[styles.row, { borderBottomColor: colors.line }]}>
        {columns.map((col, idx) => (
          <View
            key={col.label + idx}
            style={[
              styles.cell,
              { flex: col.flex ?? 1 },
              col.align === 'right' ? styles.right : null,
            ]}
          >
            <Text style={[styles.th, { color: colors.muted }]}>{col.label}</Text>
          </View>
        ))}
      </View>

      {rows.map((cells, rIdx) => {
        const isLast = rIdx === rows.length - 1;
        return (
          <View
            key={rIdx}
            style={[
              styles.row,
              !isLast ? { borderBottomColor: colors.line } : styles.lastRow,
            ]}
          >
            {cells.map((cell, cIdx) => {
              const col = columns[cIdx];
              return (
                <View
                  key={cIdx}
                  style={[
                    styles.cell,
                    { flex: col?.flex ?? 1 },
                    col?.align === 'right' ? styles.right : null,
                  ]}
                >
                  {typeof cell === 'string' || typeof cell === 'number' ? (
                    <Text style={[styles.td, { color: colors.text }]}>
                      {String(cell)}
                    </Text>
                  ) : (
                    cell
                  )}
                </View>
              );
            })}
          </View>
        );
      })}
    </GlassCard>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    paddingHorizontal: 6,
  },
  lastRow: {
    borderBottomWidth: 0,
  },
  cell: {
    paddingVertical: 10,
    paddingHorizontal: 6,
  },
  right: {
    alignItems: 'flex-end',
  },
  th: {
    fontSize: 12,
    fontWeight: '600',
  },
  td: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
});
