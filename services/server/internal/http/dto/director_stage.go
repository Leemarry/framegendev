package dto

// DirectorStageStoryboard is the current storyboard section supplied to the
// director-stage planner. Plain text is preferred; markdown keeps headings and
// shot structure when the caller has it.
type DirectorStageStoryboard struct {
	HeadingText string `json:"headingText,omitempty"`
	Markdown    string `json:"markdown,omitempty"`
	PlainText   string `json:"plainText,omitempty"`
}

// DirectorStagePlanRequest asks the configured text model for one structured
// director-stage scene plan. It never mutates persisted workflow data.
type DirectorStagePlanRequest struct {
	Prompt        string                  `json:"prompt,omitempty"`
	Storyboard    DirectorStageStoryboard `json:"storyboard,omitempty"`
	ExistingScene string                  `json:"existingScene,omitempty"`
	Executor      string                  `json:"executor,omitempty"`
	RouteID       string                  `json:"routeId,omitempty"`
	Model         string                  `json:"model,omitempty"`
}

// DirectorScenePlanSettings carries optional scene-level settings.
type DirectorScenePlanSettings struct {
	BackgroundColor string   `json:"backgroundColor,omitempty"`
	GroundOpacity   *float64 `json:"groundOpacity,omitempty"`
	ShowGround      *bool    `json:"showGround,omitempty"`
	ShowGrid        *bool    `json:"showGrid,omitempty"`
}

// DirectorScenePlanKeyframe is one optional animation beat in seconds.
type DirectorScenePlanKeyframe struct {
	Time     *float64  `json:"time"`
	Position []float64 `json:"position,omitempty"`
	Rotation []float64 `json:"rotation,omitempty"`
	Pose     string    `json:"pose,omitempty"`
	FOV      *float64  `json:"fov,omitempty"`
}

// DirectorScenePlanCharacter is one character to add or update by name.
type DirectorScenePlanCharacter struct {
	Name      string                      `json:"name"`
	BodyType  string                      `json:"bodyType,omitempty"`
	Color     string                      `json:"color,omitempty"`
	Position  []float64                   `json:"position,omitempty"`
	Rotation  []float64                   `json:"rotation,omitempty"`
	Scale     *float64                    `json:"scale,omitempty"`
	Pose      string                      `json:"pose,omitempty"`
	Keyframes []DirectorScenePlanKeyframe `json:"keyframes,omitempty"`
}

// DirectorScenePlanProp is one basic-geometry prop to add or update by name.
type DirectorScenePlanProp struct {
	Name     string    `json:"name"`
	Geometry string    `json:"geometry,omitempty"`
	Color    string    `json:"color,omitempty"`
	Position []float64 `json:"position,omitempty"`
	Rotation []float64 `json:"rotation,omitempty"`
	Scale    []float64 `json:"scale,omitempty"`
}

// DirectorScenePlanCamera is one camera to add or update by name.
type DirectorScenePlanCamera struct {
	Name      string                      `json:"name"`
	Position  []float64                   `json:"position,omitempty"`
	Target    []float64                   `json:"target,omitempty"`
	FOV       *float64                    `json:"fov,omitempty"`
	Active    bool                        `json:"active,omitempty"`
	Keyframes []DirectorScenePlanKeyframe `json:"keyframes,omitempty"`
}

// DirectorScenePlan is the normalized, validated scene plan returned to the
// caller. It is intentionally an upsert plan: it never asks the client to
// delete objects that are not mentioned.
type DirectorScenePlan struct {
	DurationSeconds *float64                     `json:"durationSeconds,omitempty"`
	Scene           *DirectorScenePlanSettings   `json:"scene,omitempty"`
	Characters      []DirectorScenePlanCharacter `json:"characters"`
	Props           []DirectorScenePlanProp      `json:"props"`
	Cameras         []DirectorScenePlanCamera    `json:"cameras"`
}

// DirectorStagePlanResponse is the public plan-generation result.
type DirectorStagePlanResponse struct {
	Summary string            `json:"summary"`
	Plan    DirectorScenePlan `json:"plan"`
}
