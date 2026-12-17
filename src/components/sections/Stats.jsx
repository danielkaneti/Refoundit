import styled from 'styled-components';
import { Section, Container, SectionTitle } from '@components/ui';
import useInView from '@hooks/useInView';
import useCountUp from '@hooks/useCountUp';
import { countUp } from '@styles/animations';

const Row = styled.div`
  display: flex;
  justify-content: center;
  gap: clamp(24px, 5vw, 64px);
  flex-wrap: wrap;
`;

const StatCard = styled.div`
  padding: 28px 40px;
  border-radius: ${({ theme }) => theme.radii.lg};
  background: ${({ theme }) => theme.colors.white};
  box-shadow: ${({ theme }) => theme.shadows.md};
  min-width: 200px;
  text-align: center;
  animation: ${({ $visible }) => ($visible ? countUp : 'none')} 0.5s ease both;
  animation-delay: ${({ $delay }) => $delay}s;
`;

const StatValue = styled.div`
  font-size: clamp(28px, 4vw, 42px);
  font-weight: 900;
  background: linear-gradient(
    135deg,
    ${({ theme }) => theme.colors.teal},
    ${({ theme }) => theme.colors.navy}
  );
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
`;

const StatLabel = styled.div`
  font-size: 14px;
  color: ${({ theme }) => theme.colors.gray500};
  margin-top: 6px;
`;

export default function Stats() {
  const [ref, vis] = useInView();
  const users = useCountUp(332706, 2500, vis);
  const amount = useCountUp(382, 2500, vis);

  const stats = [
    { val: `${users.toLocaleString()}+`, label: 'משתמשים רשומים' },
    { val: `${amount}M₪`, label: 'שווי החזרים שבוצעו' },
    { val: '~8,000₪', label: 'החזר ממוצע' },
  ];

  return (
    <Section $bg="#F7F9FC">
      <Container>
        <div ref={ref}>
          <SectionTitle sub="המספרים מדברים בעד עצמם">
            🏆 ההישגים שלנו
          </SectionTitle>
          <Row>
            {stats.map((s, i) => (
              <StatCard key={i} $visible={vis} $delay={i * 0.15}>
                <StatValue>{s.val}</StatValue>
                <StatLabel>{s.label}</StatLabel>
              </StatCard>
            ))}
          </Row>
        </div>
      </Container>
    </Section>
  );
}
