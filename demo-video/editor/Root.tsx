import { Composition } from "remotion";
import { Promo, type PromoProps } from "./Promo";

const empty: PromoProps = {
  fps: 60,
  intro: 2000,
  outro: 2600,
  total: 6000,
  segments: [],
  camera: [],
  clicks: [],
  cursor: [],
  frames: [],
};

export const Root = () => (
  <Composition
    id="Promo"
    component={Promo}
    width={1920}
    height={1080}
    fps={60}
    durationInFrames={360}
    defaultProps={empty}
    calculateMetadata={({ props }) => ({
      durationInFrames: Math.ceil((props.total / 1000) * props.fps),
      fps: props.fps,
    })}
  />
);
