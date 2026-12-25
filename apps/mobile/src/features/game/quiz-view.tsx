/**
 * 답안 단계. 문제가 처음 그려진 프레임부터 누른 순간까지를 ms로 잼 (기획안 8.1·9.3).
 * 회차마다 key={roundId}로 새로 마운트됨.
 */
import * as Haptics from 'expo-haptics';
import { useLayoutEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { now } from '@/services/clock';

import { ChoiceButton, type ChoiceTone } from './choice-button';
import { Countdown } from './countdown';
import { questionShownAt, type RoundState } from './round-reducer';
import { useShortScreen, useTopSpace } from './use-top-space';

type Quiz = Extract<RoundState, { phase: 'quiz' }>;

interface Props {
  quiz: Quiz;
  onAnswer: (choiceIndex: number, clientElapsedMs: number) => void;
}

export function QuizView({ quiz, onAnswer }: Props) {
  const paddingTop = useTopSpace();
  const short = useShortScreen();
  const shownAtRef = useRef<number | null>(null);

  const { resumed, receivedAt, elapsedAtReceipt } = quiz;
  useLayoutEffect(() => {
    // 레이아웃 직후 다음 프레임 = 화면에 실제로 그려진 시점에 가장 가까움.
    // 문제 메시지를 새로 받을 때만 다시 잼 (답·ack로 quiz 객체가 바뀌어도 유지)
    const id = requestAnimationFrame(() => {
      shownAtRef.current = questionShownAt({ resumed, receivedAt, elapsedAtReceipt }, now());
    });
    return () => cancelAnimationFrame(id);
  }, [resumed, receivedAt, elapsedAtReceipt]);

  const handlePressIn = (index: number) => {
    const pressedAt = now();
    const shownAt = shownAtRef.current;
    if (shownAt === null || quiz.answer) return;
    void Haptics.selectionAsync();
    onAnswer(index, pressedAt - shownAt);
  };

  const deadline = quiz.receivedAt - quiz.elapsedAtReceipt + quiz.answerWindowMs;
  const toneOf = (i: number): ChoiceTone =>
    !quiz.answer ? 'idle' : quiz.answer.choiceIndex === i ? 'selected' : 'dimmed';

  return (
    <View style={[styles.wrap, short && styles.wrapShort, { paddingTop }]}>
      <Countdown deadline={deadline} totalMs={quiz.answerWindowMs} />
      <View style={styles.questionBox}>
        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.center}>
          {quiz.category}
        </ThemedText>
        <ThemedText type="subtitle" style={[styles.question, short && styles.questionShort]}>
          {quiz.text}
        </ThemedText>
      </View>
      <View style={[styles.choices, short && styles.choicesShort]}>
        {quiz.choices.map((c, i) => (
          <ChoiceButton
            key={i}
            index={i}
            label={c}
            tone={toneOf(i)}
            disabled={quiz.answer !== null}
            short={short}
            onPressIn={handlePressIn}
          />
        ))}
      </View>
      <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
        {quiz.answer
          ? quiz.answer.clientElapsedMs !== null
            ? `${(quiz.answer.clientElapsedMs / 1000).toFixed(3)}초 · ${
                quiz.answer.status === 'sending' ? '전송 중' : quiz.answer.status === 'accepted' ? '제출됨' : '인정되지 않음'
              }`
            : '이미 제출한 문제예요'
          : quiz.resumed
            ? '다시 돌아왔어요. 시간은 이어서 흘러요'
            : '한 번 고르면 바꿀 수 없어요'}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, gap: 24 },
  wrapShort: { gap: 16 },
  questionBox: { gap: 4 },
  question: { textAlign: 'center', fontSize: 28, lineHeight: 38 },
  questionShort: { fontSize: 24, lineHeight: 32 },
  choices: { gap: 12 },
  choicesShort: { gap: 8 },
  center: { textAlign: 'center' },
});
