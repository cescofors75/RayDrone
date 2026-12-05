import Mathlib.Basic.Real.Basic
import Mathlib.Tactic.FieldSimp
import Mathlib.Tactic.Ring
import Mathlib.Tactic.NormNum

namespace RayDrone
noncomputable section

-- Positive-half tail of a continuous triangular offset, for 0 ≤ x ≤ A.
def tailMass (A x : ℝ) : ℝ := (A - x)^2 / (2*A^2)

theorem center (A : ℝ) (h : A ≠ 0) :
    1 - 2 * tailMass A (1/2) = 1/A - 1/(4*A^2) := by
  unfold tailMass
  field_simp
  ring

theorem interior (A k : ℝ) (h : A ≠ 0) :
    tailMass A (k-1/2) - tailMass A (k+1/2) = (A-k)/A^2 := by
  unfold tailMass
  field_simp
  ring

theorem edge (A : ℝ) (h : A ≠ 0) :
    tailMass A (A-1/2) = 1/(8*A^2) := by
  unfold tailMass
  field_simp
  ring

theorem bias (A w I L C R : ℝ) (h : A ≠ 0) :
    w*(I + (1-2*tailMass A (1/2))*C + tailMass A (A-1/2)*(L+R))
      - w*(I+C/A) = w*(L-2*C+R)/(8*A^2) := by
  rw [center A h, edge A h]
  field_simp
  ring

theorem impulse : 1 - 2 * tailMass 1 (1/2) = 3/4 := by
  norm_num [tailMass]

def countLeft (j : ℝ) : ℝ := j*(j+1)/2

theorem countStep (j : ℝ) : countLeft j - countLeft (j-1) = j := by
  unfold countLeft
  ring

theorem totalCount (A : ℝ) : 2 * countLeft (A-1) + A = A^2 := by
  unfold countLeft
  ring

theorem importanceTerm (p q x : ℝ) (h : q ≠ 0) :
    q * ((p/q)*x) = p*x := by
  field_simp

theorem mse (N μ v t m1 m2 : ℝ) (h : N ≠ 0)
    (h1 : m1 = N*μ) (h2 : m2 = N*v + (N*μ)^2) :
    m2/N^2 - 2*t*m1/N + t^2 = v/N + (μ-t)^2 := by
  rw [h1, h2]
  field_simp
  ring

def visits : ℕ → ℝ → ℝ
  | 0, _ => 1
  | n+1, r => 1 + r * visits n r

theorem finiteTail (n : ℕ) (r : ℝ) :
    (1-r) * visits n r = 1 - r^(n+1) := by
  induction n with
  | zero => simp [visits]
  | succ n ih =>
    calc
      (1-r)*visits (n+1) r = (1-r) + r*((1-r)*visits n r) := by
        rw [visits]
        ring
      _ = 1 - r^((n+1)+1) := by
        rw [ih, pow_succ r (n+1)]
        ring

end
end RayDrone
#print axioms RayDrone.center
#print axioms RayDrone.interior
#print axioms RayDrone.edge
#print axioms RayDrone.bias
#print axioms RayDrone.impulse
#print axioms RayDrone.countStep
#print axioms RayDrone.totalCount
#print axioms RayDrone.importanceTerm
#print axioms RayDrone.mse
#print axioms RayDrone.finiteTail
